import { describe, expect, it } from 'vitest';
import { driftOf, resetRhythm, stepRhythm, type RhythmAction, type RhythmPhase } from './rhythm';

const cfg = { tolerance: 0.04, sustain: 1.5 };

/** Run the machine over a list of (t, pace) samples against a fixed cadence. */
function run(samples: [number, number][], cadence = 172, graceSec = 6, start: RhythmPhase = resetRhythm()) {
  let phase = start;
  const actions: [number, RhythmAction][] = [];
  for (const [now, pace] of samples) {
    const r = stepRhythm(phase, { now, pace, cadence, graceSec }, cfg);
    phase = r.phase;
    if (r.action !== 'none') actions.push([now, r.action]);
  }
  return { phase, actions };
}

/** samples every 0.1 s from t0 to t1 at a constant pace */
function hold(t0: number, t1: number, pace: number): [number, number][] {
  const out: [number, number][] = [];
  for (let t = t0; t <= t1 + 1e-9; t += 0.1) out.push([+t.toFixed(2), pace]);
  return out;
}

describe('driftOf', () => {
  it('classifies relative to pace with tolerance', () => {
    expect(driftOf(172, 172, 0.04)).toBe('ok');
    expect(driftOf(166, 172, 0.04)).toBe('ok'); // 3.6 %
    expect(driftOf(160, 172, 0.04)).toBe('slow'); // 7.5 %
    expect(driftOf(185, 172, 0.04)).toBe('fast');
  });
});

describe('rhythm state machine', () => {
  it('stays ok when matched', () => {
    expect(run(hold(0, 5, 172)).actions).toEqual([]);
  });

  it('ignores a short dip (< 1.5 s)', () => {
    const r = run([...hold(0, 1, 172), ...hold(1.1, 2.2, 150), ...hold(2.3, 6, 172)]);
    expect(r.actions).toEqual([]);
    expect(r.phase.kind).toBe('ok');
  });

  it('warns once after 1.5 s of slowing, then walkman-slows after the grace period', () => {
    const r = run([...hold(0, 1, 172), ...hold(1.1, 12, 150)], 172, 6);
    expect(r.actions.map((a) => a[1])).toEqual(['warn', 'walkman_slow']);
    const [warnAt, slowAt] = r.actions.map((a) => a[0]);
    expect(warnAt).toBeCloseTo(2.6, 5); // 1.1 + 1.5
    expect(slowAt).toBeCloseTo(8.6, 5); // + 6 s grace
    expect(r.phase.kind).toBe('transition');
  });

  it('back on beat during the grace period: back_on_beat, no transition', () => {
    const r = run([...hold(0, 4, 150), ...hold(4.1, 12, 171)], 172, 6);
    expect(r.actions.map((a) => a[1])).toEqual(['warn', 'back_on_beat']);
    expect(r.phase.kind).toBe('ok');
  });

  it('speeding up: walkman_fast without a warning', () => {
    const r = run([...hold(0, 1, 172), ...hold(1.1, 4, 190)]);
    expect(r.actions).toEqual([[2.6, 'walkman_fast']]);
  });

  it('overshooting during the warning clears it and starts a fast drift', () => {
    const r = run([...hold(0, 3, 150), ...hold(3.1, 6, 190)], 172, 10);
    expect(r.actions.map((a) => a[1])).toEqual(['warn', 'clear', 'walkman_fast']);
  });

  it('direction change restarts the sustain timer', () => {
    const r = run([...hold(0, 1.0, 150), ...hold(1.1, 2.0, 190)]);
    expect(r.actions).toEqual([]); // neither drift lasted 1.5 s
  });

  it('transition is frozen until reset', () => {
    const r = run(hold(0, 10, 150), 172, 1, { kind: 'transition' });
    expect(r.actions).toEqual([]);
    expect(r.phase.kind).toBe('transition');
  });
});
