// Run goal math: stride calibration and target cadence (pure, unit-tested in goal.test.ts).
import type { RunGoal } from '../session/types';

export interface CalibrationSample {
  cadence: number; // steps/min
  speedMps: number; // m/s (GPS)
}

/** Used when calibration has no usable sample (typical recreational runner). */
export const DEFAULT_STRIDE_M = 1.1;

/** Target speed for a goal, m/s. 10 km in 50 min → 3.33 m/s. */
export function goalSpeedMps(goal: RunGoal): number {
  if (!(goal.distanceKm > 0) || !(goal.targetMin > 0)) return 0;
  return (goal.distanceKm * 1000) / (goal.targetMin * 60);
}

/** Pace for a goal in min/km. 10 km in 50 min → 5. */
export function goalPaceMinPerKm(goal: RunGoal): number {
  return goal.distanceKm > 0 ? goal.targetMin / goal.distanceKm : 0;
}

/** Stride length (m/step) = speed / step rate, median over plausible samples. */
export function calibrateStride(samples: CalibrationSample[]): number {
  const strides = samples
    .filter((s) => s.cadence >= 100 && s.cadence <= 230 && s.speedMps > 0.8 && s.speedMps < 8)
    .map((s) => s.speedMps / (s.cadence / 60))
    .filter((x) => x > 0.4 && x < 2.5)
    .sort((a, b) => a - b);
  if (!strides.length) return DEFAULT_STRIDE_M;
  const m = strides.length >> 1;
  return strides.length % 2 ? strides[m] : (strides[m - 1] + strides[m]) / 2;
}

/** Cadence (spm) that reaches the goal with this stride, clamped to the engine range 120–200. */
export function targetCadenceFor(goal: RunGoal, strideM: number): number {
  const v = goalSpeedMps(goal);
  const stride = strideM > 0 ? strideM : DEFAULT_STRIDE_M;
  if (!v) return 170;
  const spm = (v * 60) / stride;
  return Math.min(200, Math.max(120, spm));
}

/**
 * Demo data: 3 min of warm-up, one sample every 10 s (18 samples), ~166 spm at ~3.18 m/s
 * → stride ≈ 1.15 m → 10 km in 50 min asks for ≈ 174 spm. Deterministic (no Math.random).
 */
export function simulatedCalibration(): CalibrationSample[] {
  const out: CalibrationSample[] = [];
  for (let i = 0; i < 18; i++) {
    const cadence = 166 + 3 * Math.sin(i * 1.3) + (i < 3 ? -4 + i * 1.5 : 0);
    const stride = 1.149 + 0.02 * Math.sin(i * 0.7 + 1);
    out.push({ cadence: +cadence.toFixed(1), speedMps: +((cadence / 60) * stride).toFixed(3) });
  }
  return out;
}
