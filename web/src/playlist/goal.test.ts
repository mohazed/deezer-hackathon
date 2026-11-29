import { describe, expect, it } from 'vitest';
import { calibrateStride, goalPaceMinPerKm, goalSpeedMps, simulatedCalibration, targetCadenceFor } from './goal';

describe('goal math', () => {
  const goal = { distanceKm: 10, targetMin: 50 };
  it('10 km in 50 min = 5:00/km = 3.33 m/s', () => {
    expect(goalPaceMinPerKm(goal)).toBe(5);
    expect(goalSpeedMps(goal)).toBeCloseTo(3.333, 3);
  });
  it('stride 1.15 m → ~174 spm', () => {
    expect(targetCadenceFor(goal, 1.15)).toBeCloseTo(173.9, 1);
  });
  it('clamps to 120–200 and handles bad input', () => {
    expect(targetCadenceFor({ distanceKm: 10, targetMin: 30 }, 1.0)).toBe(200);
    expect(targetCadenceFor({ distanceKm: 1, targetMin: 60 }, 1.0)).toBe(120);
    expect(targetCadenceFor({ distanceKm: 0, targetMin: 50 }, 1.1)).toBe(170);
  });
  it('calibrateStride = median speed / step rate, ignores junk', () => {
    const s = calibrateStride([
      { cadence: 180, speedMps: 3.3 }, // 1.1
      { cadence: 160, speedMps: 3.2 }, // 1.2
      { cadence: 170, speedMps: 3.4 }, // 1.2
      { cadence: 0, speedMps: 3 },
      { cadence: 170, speedMps: 0 },
    ]);
    expect(s).toBeCloseTo(1.2, 3);
    expect(calibrateStride([])).toBe(1.1);
  });
  it('simulated calibration lands on ~174 spm for 10 km / 50 min', () => {
    const samples = simulatedCalibration();
    expect(samples.length).toBe(18);
    const stride = calibrateStride(samples);
    expect(stride).toBeGreaterThan(1.12);
    expect(stride).toBeLessThan(1.18);
    expect(Math.round(targetCadenceFor(goal, stride))).toBeGreaterThanOrEqual(172);
    expect(Math.round(targetCadenceFor(goal, stride))).toBeLessThanOrEqual(176);
  });
});
