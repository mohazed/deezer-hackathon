import { describe, expect, it } from 'vitest';
import { planCrossfade, samePace } from './mix';

const cfg = { SAME_PACE_BARS: 4, SAME_PACE_MAX_SEC: 12, TEMPO_CHANGE_BARS: 0.5 };

describe('planCrossfade', () => {
  it('same pace: a long beat-matched blend (4 bars)', () => {
    const bar = (4 * 60) / 86; // 2.79 s
    const x = planCrossfade({ outCadence: 172, inCadence: 172, bar, outLeft: 30 }, cfg);
    expect(x.samePace).toBe(true);
    expect(x.fade).toBeCloseTo(4 * bar, 5);
    expect(x.bars).toBeCloseTo(4, 5);
    expect(x.outRate).toBe(1);
  });

  it('same pace with a small tempo gap: the outgoing track is rate-matched', () => {
    const x = planCrossfade({ outCadence: 170, inCadence: 174, bar: 2.8, outLeft: 30 }, cfg);
    expect(x.samePace).toBe(true);
    expect(x.outRate).toBeCloseTo(174 / 170, 6);
    expect(x.fade).toBeGreaterThan(10);
  });

  it('same pace: capped by SAME_PACE_MAX_SEC and by the audio left', () => {
    expect(planCrossfade({ outCadence: 140, inCadence: 140, bar: 3.43, outLeft: 60 }, cfg).fade).toBe(12);
    expect(planCrossfade({ outCadence: 172, inCadence: 172, bar: 2.79, outLeft: 5 }, cfg).fade).toBe(5);
  });

  it('tempo change: short half-bar fade, no rate change', () => {
    const x = planCrossfade({ outCadence: 172, inCadence: 150, bar: 2.8, outLeft: 30 }, cfg);
    expect(x.samePace).toBe(false);
    expect(x.fade).toBeCloseTo(1.4, 5);
    expect(x.outRate).toBe(1);
  });

  it('samePace uses a 4 % window', () => {
    expect(samePace(172, 178)).toBe(true);
    expect(samePace(172, 180)).toBe(false);
  });
});
