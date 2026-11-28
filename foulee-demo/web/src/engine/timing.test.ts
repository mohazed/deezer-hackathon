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
