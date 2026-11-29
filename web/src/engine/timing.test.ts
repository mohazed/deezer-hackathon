import { describe, expect, it } from 'vitest';
import {
  barDuration,
  beatPeriod,
  equalPowerCurve,
  extendGrid,
  halfBeatTimes,
  incomingOffset,
  markDownbeats,
  nextDownbeat,
  planCountdown,
  chooseCountdown,
  speechBounds,
  type GridBeat,
} from './timing';

/** grid of beats at `bpm` starting at t0, downbeat every 4 beats starting at beat `firstDown`. */
function grid(bpm: number, t0: number, n: number, firstDown = 0): GridBeat[] {
  const p = 60 / bpm;
  return Array.from({ length: n }, (_, i) => ({ time: t0 + i * p, isDownbeat: (i - firstDown) % 4 === 0 }));
}

describe('markDownbeats', () => {
  it('marks beats close to downbeats', () => {
    expect(markDownbeats({ beats: [0.5, 1, 1.5, 2, 2.5], downbeats: [0.51, 2.49] })).toEqual([
      true,
      false,
      false,
      false,
      true,
    ]);
  });
  it('falls back to every 4th beat', () => {
    expect(markDownbeats({ beats: [0, 1, 2, 3, 4], downbeats: [] })).toEqual([true, false, false, false, true]);
  });
});

describe('periods', () => {
  const beats = Array.from({ length: 40 }, (_, i) => 0.3 + i * 0.7);
  const downbeats = beats.filter((_, i) => i % 4 === 0);
  it('beatPeriod uses median interval', () => {
    expect(beatPeriod({ beats, bpm: 85 })).toBeCloseTo(0.7);
  });
  it('barDuration uses downbeats', () => {
    expect(barDuration({ beats, downbeats, bpm: 85 })).toBeCloseTo(2.8);
  });
  it('barDuration falls back to 4 beats', () => {
    expect(barDuration({ beats, downbeats: [], bpm: 85 })).toBeCloseTo(2.8);
  });
});

describe('incomingOffset', () => {
  const t = { beats: [0.2, 0.9, 1.6], downbeats: [0.2, 3.0, 5.8], hookStart: 12.3, duration: 30 };
  it('starts at first downbeat ≥ 0.5 s', () => {
    expect(incomingOffset(t, false)).toBe(3.0);
  });
  it('starts at hookStart for sprint', () => {
    expect(incomingOffset(t, true)).toBe(12.3);
  });
  it('ignores a hook too close to the end', () => {
    expect(incomingOffset({ ...t, hookStart: 28 }, true)).toBe(3.0);
  });
});

describe('nextDownbeat', () => {
  it('finds the first downbeat at/after a time', () => {
    const g = grid(120, 0, 16); // p = 0.5, downbeats at 0, 2, 4, 6
    expect(nextDownbeat(g, 0.3)!.time).toBe(2);
    expect(nextDownbeat(g, 2)!.time).toBe(2);
    expect(nextDownbeat(g, 7)).toBeNull();
  });
});

describe('planCountdown (sprint scheduling)', () => {
  it('uses 3 beats before the next downbeat when there is enough lead', () => {
    const g = grid(120, 0, 32); // downbeats at 0,2,4…; beats every 0.5
    const plan = planCountdown(g, 0.1, 0.3)!;
    // downbeat at 2: beats before it at 0.5,1.0,1.5 — first is ≥ 0.4 → ok
    expect(plan.counts).toEqual([0.5, 1, 1.5]);
    expect(plan.go).toBe(2);
  });

  it('skips to the following bar when the first count would be too soon', () => {
    const g = grid(120, 0, 32);
    const plan = planCountdown(g, 0.3, 0.3)!; // needs first count ≥ 0.6 → 0.5 too early
    expect(plan.counts).toEqual([2.5, 3, 3.5]);
    expect(plan.go).toBe(4);
  });

  it('countdown beats are consecutive and go is a downbeat', () => {
    const g = grid(86, 0.41, 40, 2);
    const now = 3.37;
    const plan = planCountdown(g, now, 0.3)!;
    const p = 60 / 86;
    expect(plan.counts[0]).toBeGreaterThanOrEqual(now + 0.3);
    expect(plan.counts[1] - plan.counts[0]).toBeCloseTo(p);
    expect(plan.counts[2] - plan.counts[1]).toBeCloseTo(p);
    expect(plan.go - plan.counts[2]).toBeCloseTo(p);
    expect(g.find((b) => b.time === plan.go)!.isDownbeat).toBe(true);
    // the bar must not be more than one bar + 3 beats away
    expect(plan.go - now).toBeLessThan(7 * p + 0.3 + 1e-9);
  });

  it('returns null when the grid runs out', () => {
    expect(planCountdown(grid(120, 0, 6), 1.5, 0.3)).toBeNull();
  });

  it('works on an extended grid', () => {
    const g = extendGrid(grid(120, 0, 6), 0.5, 10);
    const plan = planCountdown(g, 1.5, 0.3)!;
    expect(plan.go).toBeCloseTo(4);
    expect(plan.counts).toEqual([2.5, 3, 3.5]);
  });
});

describe('planCountdown with clip lengths (sprint countdown bug)', () => {
  // Real case reproduced in the browser: NOKIA, 125.9 BPM full-time (beat 0.477 s),
  // hype-us clips "Three!" 0.622 s, "Two!" 0.351 s, "One!" 0.55 s. On consecutive
  // beats "Three" was still talking when "Two" started, and "One" ran into "Go".
  const nokia = grid(125.9, 0.2, 30);
  const durs: [number, number, number] = [0.622, 0.351, 0.55];

  it('the old plan (no durations) overlaps the clips', () => {
    const plan = planCountdown(nokia, 1, 0.3)!;
    expect(plan.stride).toBe(1);
    expect(plan.counts[0] + durs[0]).toBeGreaterThan(plan.counts[1]);
  });

  it('switches to every other beat when a clip is longer than a beat', () => {
    const plan = planCountdown(nokia, 1, { minLead: 0.3, durs, strides: [1, 2] })!;
    expect(plan.stride).toBe(2);
    const t = [...plan.counts, plan.go];
    for (let j = 0; j < 3; j++) expect(t[j] + durs[j]).toBeLessThan(t[j + 1]);
    expect(nokia.find((b) => Math.abs(b.time - plan.go) < 1e-9)!.isDownbeat).toBe(true);
    // counts stay on the grid, 2 beats apart
    const p = 60 / 125.9;
    expect(plan.counts[1] - plan.counts[0]).toBeCloseTo(2 * p);
    expect(plan.go - plan.counts[2]).toBeCloseTo(2 * p);
  });

  it('keeps consecutive beats when the clips fit (half-time 86 BPM)', () => {
    const g = grid(86, 0.41, 30);
    const plan = planCountdown(g, 1, { minLead: 0.3, durs, strides: [1, 2] })!;
    expect(plan.stride).toBe(1);
  });

  it('200 BPM full-time: every other beat is still too short for 0.62 s, 4 works', () => {
    const g = grid(200, 0, 30); // beat 0.3 s
    expect(planCountdown(g, 1, { durs, strides: [1, 2] })).toBeNull();
    expect(planCountdown(g, 1, { durs, strides: [1, 2, 4] })!.stride).toBe(4);
  });

  it('respects `earliest` (a transition still landing)', () => {
    const g = grid(120, 0, 32);
    const plan = planCountdown(g, 0.1, { minLead: 0.3, earliest: 4.2 })!;
    expect(plan.counts[0]).toBeGreaterThanOrEqual(4.2);
    expect(plan.go).toBe(6);
  });

  it('chooseCountdown falls back to shorter clips, then beeps', () => {
    const g = grid(200, 0, 30);
    const pick = chooseCountdown(g, 1, [
      { key: 'coach', durs },
      { key: 'shared', durs: [0.6, 0.6, 0.6] },
      { key: 'beep', durs: [0.15, 0.15, 0.15], strides: [1] },
    ])!;
    expect(pick.key).toBe('beep');
    expect(pick.plan.stride).toBe(1);
    const pick2 = chooseCountdown(g, 1, [
      { key: 'coach', durs },
      { key: 'shared', durs: [0.25, 0.2, 0.25] },
    ])!;
    expect(pick2.key).toBe('shared');
  });
});

describe('speechBounds', () => {
  it('finds the voiced part of a clip', () => {
    const sr = 1000;
    const x = new Float32Array(1000); // 1 s
    for (let i = 200; i < 500; i++) x[i] = 0.5;
    const b = speechBounds(x, sr);
    expect(b.start).toBeCloseTo(0.19);
    expect(b.end).toBeCloseTo(0.54);
  });
  it('silent clip → whole clip', () => {
    expect(speechBounds(new Float32Array(500), 1000)).toEqual({ start: 0, end: 0.5 });
  });
});

describe('extendGrid', () => {
  it('continues the downbeat cycle', () => {
    const g = extendGrid(grid(120, 0, 6), 0.5, 4.1);
    expect(g.map((b) => b.time)).toEqual([0, 0.5, 1, 1.5, 2, 2.5, 3, 3.5, 4]);
    expect(g.filter((b) => b.isDownbeat).map((b) => b.time)).toEqual([0, 2, 4]);
  });
});

describe('curves', () => {
  it('equal power in/out sums to unit power', () => {
    const a = equalPowerCurve(8, 'in');
    const b = equalPowerCurve(8, 'out');
    expect(a[0]).toBe(0);
    expect(a[8]).toBeCloseTo(1);
    for (let i = 0; i <= 8; i++) expect(a[i] ** 2 + b[i] ** 2).toBeCloseTo(1);
  });
  it('half beats are 2 per beat', () => {
    expect(halfBeatTimes([0, 1, 2])).toEqual([0, 0.5, 1, 1.5, 2]);
  });
});
