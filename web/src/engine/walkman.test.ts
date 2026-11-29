import { describe, expect, it } from 'vitest';
import { planWalkman, type WalkmanConfig } from './walkman';

const cfg: WalkmanConfig = {
  STUTTERS: 3,
  GRAIN: 0.12,
  GRAIN_GAP: 0.015,
  WOBBLE_SHARE: 0.45,
  WOW_HZ: 5.5,
  WOW_DEPTH: 0.045,
  FLUTTER_HZ: 14,
  FLUTTER_DEPTH: 0.012,
  SLOW_RATE: 0.5,
  FAST_RATE: 1.9,
  CHIRP: 0.35,
  FX_LEVEL: 0.8,
  MECH_LEVEL: 0.5,
};

describe('planWalkman', () => {
  it('stutters repeat the same grain from the current position, then wobble, then ramp', () => {
    const p = planWalkman(10, 11.8, 20, 'slow', cfg, 30);
    expect(p.grains).toHaveLength(3);
    expect(p.grains.every((g) => g.offset === 20)).toBe(true);
    expect(p.grains[0].at).toBe(10);
    expect(p.grains[1].at - p.grains[0].at).toBeCloseTo(0.135);
    expect(p.grains[0].dur).toBeCloseTo(0.12);
    expect(p.stutterEnd).toBeCloseTo(10.405);
    expect(p.wobbleEnd).toBeGreaterThan(p.stutterEnd);
    expect(p.wobbleEnd).toBeLessThan(p.end);
    expect(p.tapeOffset).toBeCloseTo(20.12);
    expect(p.finalRate).toBe(0.5);
  });

  it('speeding uses the fast rate', () => {
    expect(planWalkman(0, 1.8, 5, 'fast', cfg, 30).finalRate).toBe(1.9);
  });

  it('stutters never take more than 40 % of a short effect', () => {
    const p = planWalkman(0, 0.6, 5, 'slow', cfg, 30);
    expect(p.stutterEnd).toBeLessThanOrEqual(0.24 + 1e-9);
  });

  it('clamps grain offsets inside the buffer', () => {
    const p = planWalkman(0, 1.8, 29.99, 'slow', cfg, 30);
    for (const g of p.grains) expect(g.offset + g.dur).toBeLessThan(30);
  });
});
