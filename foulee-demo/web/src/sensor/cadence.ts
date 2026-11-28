// Running cadence (steps/min) from a phone accelerometer, smoothed over several seconds.
//
// Pipeline:
//  1. |a| (orientation-free) is resampled to a fixed grid over the last `windowSec`.
//  2. Normalised autocorrelation over the step-period lags gives one raw estimate.
//     A 6 s window already averages ~17 steps, so a single odd step barely moves it.
//  3. Raw estimates go through a median of the last `medianOf` values (kills outliers),
//     then an exponential moving average with time constant `emaTau` (smooth glide).
//  4. Little motion or weak periodicity → `idle`: the last cadence is held, not pushed.
//
// Pure TypeScript, no DOM: fed by the devicemotion hook, unit-tested with synthetic signals.

export interface CadenceConfig {
  /** resampling rate of the analysis grid (Hz) */
  sampleHz: number;
  /** analysis window (s) */
  windowSec: number;
  /** minimum data before the first estimate (s) */
  minDataSec: number;
  /** cadence search range (steps/min); the step period and the stride period (2 steps) never overlap in it */
  minSpm: number;
  maxSpm: number;
  /** autocorrelation peak needed to trust an estimate (0–1) */
  minConfidence: number;
  /** std of |a| below which the phone is considered still (m/s²) */
  minStd: number;
  /** median over the last N raw estimates */
  medianOf: number;
  /** EMA time constant (s) */
  emaTau: number;
  /** seconds without a trusted estimate before the status becomes idle */
  idleAfter: number;
  /** stillness is judged on this recent slice only, so a stop shows quickly even with a long window (s) */
  stillSec: number;
}

export const CADENCE_DEFAULTS: CadenceConfig = {
  sampleHz: 100,
  windowSec: 6,
  minDataSec: 3,
  minSpm: 110,
  maxSpm: 215,
  minConfidence: 0.3,
  minStd: 0.6,
  medianOf: 16,
  emaTau: 4,
  idleAfter: 3,
  stillSec: 1.5,
};

export type CadenceStatus = 'waiting' | 'idle' | 'tracking';

export interface CadenceReading {
  status: CadenceStatus;
  /** smoothed cadence, held while idle; null before the first trusted estimate */
  spm: number | null;
  /** latest raw window estimate (null if untrusted) */
  raw: number | null;
  /** autocorrelation peak of the latest window, 0–1 */
  confidence: number;
}

interface Sample {
  t: number; // seconds
  m: number; // |a| in m/s²
}

/** Estimate the dominant step cadence of an evenly sampled signal. Exported for tests. */
export function estimateCadence(
  x: Float64Array,
  hz: number,
  minSpm: number,
  maxSpm: number,
): { spm: number; confidence: number; std: number } | null {
  const n = x.length;
  if (n < 8) return null;
  // light low-pass (3-tap moving average), then remove the mean (gravity + bias)
  const y = new Float64Array(n);
  for (let i = 0; i < n; i++) y[i] = (x[Math.max(0, i - 1)] + x[i] + x[Math.min(n - 1, i + 1)]) / 3;
  let mean = 0;
  for (let i = 0; i < n; i++) mean += y[i];
  mean /= n;
  let energy = 0;
  for (let i = 0; i < n; i++) {
    y[i] -= mean;
    energy += y[i] * y[i];
  }
  const std = Math.sqrt(energy / n);
  if (energy <= 1e-12) return { spm: 0, confidence: 0, std };

  const lagMin = Math.max(1, Math.floor((60 * hz) / maxSpm) - 1);
  const lagMax = Math.min(n - 2, Math.ceil((60 * hz) / minSpm) + 1);
  if (lagMax - lagMin < 2) return null;
  const r = new Float64Array(lagMax + 2);
  for (let L = lagMin - 1; L <= lagMax + 1; L++) {
    if (L < 1) continue;
    let s = 0;
    let a = 0;
    let b = 0;
    for (let i = 0; i + L < n; i++) {
      s += y[i] * y[i + L];
      a += y[i] * y[i];
      b += y[i + L] * y[i + L];
    }
    r[L] = a > 0 && b > 0 ? s / Math.sqrt(a * b) : 0;
  }
  // best true local maximum strictly inside the range (an edge value is not a period)
  let best = -1;
  for (let L = lagMin + 1; L < lagMax; L++) {
    if (r[L] >= r[L - 1] && r[L] >= r[L + 1] && (best < 0 || r[L] > r[best])) best = L;
  }
  if (best < 0) return { spm: 0, confidence: 0, std };
  // parabolic interpolation for sub-sample lag precision
  const y0 = r[best - 1];
  const y1 = r[best];
  const y2 = r[best + 1];
  const den = y0 - 2 * y1 + y2;
  const delta = den !== 0 ? Math.max(-0.5, Math.min(0.5, (0.5 * (y0 - y2)) / den)) : 0;
  const period = (best + delta) / hz;
  const spm = 60 / period;
  if (spm < minSpm || spm > maxSpm) return { spm: 0, confidence: 0, std };
  return { spm, confidence: Math.max(0, y1), std };
}

function stdOf(x: Float64Array): number {
  if (x.length === 0) return 0;
  let m = 0;
  for (const v of x) m += v;
  m /= x.length;
  let e = 0;
  for (const v of x) e += (v - m) * (v - m);
  return Math.sqrt(e / x.length);
}

function median(v: number[]): number {
  const s = [...v].sort((a, b) => a - b);
  const m = s.length >> 1;
  return s.length % 2 ? s[m] : (s[m - 1] + s[m]) / 2;
}

export class CadenceTracker {
  private readonly cfg: CadenceConfig;
  private samples: Sample[] = [];
  private history: number[] = [];
  private smoothed: number | null = null;
  private lastUpdate: number | null = null;
  private lastTrusted: number | null = null;
  private status: CadenceStatus = 'waiting';
  // step detector (visual feedback only)
  private lp: number | null = null;
  private base: number | null = null;
  private amp = 0;
  private above = false;
  private lastStep = -Infinity;
  private lastSampleT: number | null = null;

  constructor(cfg: Partial<CadenceConfig> = {}) {
    this.cfg = { ...CADENCE_DEFAULTS, ...cfg };
  }

  /** Add one accelerometer sample. `t` in seconds. Returns true when a step is detected (for UI). */
  push(t: number, ax: number, ay: number, az: number): boolean {
    if (!Number.isFinite(ax) || !Number.isFinite(ay) || !Number.isFinite(az)) return false;
    if (this.lastSampleT !== null && t <= this.lastSampleT) return false;
    const m = Math.hypot(ax, ay, az);
    const dt = this.lastSampleT === null ? 0 : Math.min(0.2, t - this.lastSampleT);
    this.lastSampleT = t;
    this.samples.push({ t, m });
    const keepFrom = t - this.cfg.windowSec - 0.5;
    let drop = 0;
    while (drop < this.samples.length && this.samples[drop].t < keepFrom) drop++;
    if (drop > 0) this.samples.splice(0, drop);
    return this.detectStep(t, m, dt);
  }

  /** Recompute the estimate; call a few times per second. `t` in seconds. */
  update(t: number): CadenceReading {
    const dt = this.lastUpdate === null ? 0 : Math.max(0, t - this.lastUpdate);
    this.lastUpdate = t;
    const { sampleHz, windowSec, minDataSec } = this.cfg;
    const first = this.samples[0];
    const last = this.samples[this.samples.length - 1];
    let raw: number | null = null;
    let confidence = 0;
    let still = false;
    // stale buffer (sensor stopped sending) counts as no data
    if (first && last && t - last.t < 0.5 && last.t - first.t >= minDataSec) {
      const from = Math.max(first.t, last.t - windowSec);
      const n = Math.floor((last.t - from) * sampleHz);
      const grid = this.resample(from, n, sampleHz);
      still = stdOf(grid.subarray(Math.max(0, n - Math.round(this.cfg.stillSec * sampleHz)))) < this.cfg.minStd;
      const est = estimateCadence(grid, sampleHz, this.cfg.minSpm, this.cfg.maxSpm);
      if (est) {
        confidence = est.confidence;
        if (!still && est.spm > 0 && est.confidence >= this.cfg.minConfidence && est.std >= this.cfg.minStd) raw = est.spm;
      }
    }

    if (raw !== null) {
      const wasIdle = this.status !== 'tracking';
      this.lastTrusted = t;
      this.history.push(raw);
      if (this.history.length > this.cfg.medianOf) this.history.shift();
      const med = median(this.history);
      if (this.smoothed === null || wasIdle) {
        // first lock, or back from a pause: start from the median, no slow glide from stale data
        this.smoothed = med;
      } else {
        const k = 1 - Math.exp(-dt / this.cfg.emaTau);
        this.smoothed += (med - this.smoothed) * k;
      }
      this.status = 'tracking';
    } else if (
      this.status === 'tracking' &&
      (still || (this.lastTrusted !== null && t - this.lastTrusted > this.cfg.idleAfter))
    ) {
      this.status = 'idle';
      this.history = []; // a fresh start when motion resumes
    } else if (this.status === 'waiting' && this.smoothed !== null) {
      this.status = 'idle';
    }
    return { status: this.status, spm: this.smoothed, raw, confidence };
  }

  reset(): void {
    this.samples = [];
    this.history = [];
    this.smoothed = null;
    this.lastUpdate = null;
    this.lastTrusted = null;
    this.status = 'waiting';
    this.lp = null;
    this.base = null;
    this.amp = 0;
    this.above = false;
    this.lastStep = -Infinity;
    this.lastSampleT = null;
  }

  private resample(from: number, n: number, hz: number): Float64Array {
    const out = new Float64Array(n);
    const s = this.samples;
    let j = 0;
    for (let i = 0; i < n; i++) {
      const tt = from + i / hz;
      while (j < s.length - 2 && s[j + 1].t < tt) j++;
      const a = s[j];
      const b = s[Math.min(j + 1, s.length - 1)];
      const span = b.t - a.t;
      const f = span > 0 ? Math.min(1, Math.max(0, (tt - a.t) / span)) : 0;
      out[i] = a.m + (b.m - a.m) * f;
    }
    return out;
  }

  /** Threshold crossing on a low-passed |a| with an adaptive amplitude and a refractory period. */
  private detectStep(t: number, m: number, dt: number): boolean {
    if (this.lp === null || this.base === null) {
      this.lp = m;
      this.base = m;
      return false;
    }
    const ema = (tau: number) => (dt > 0 ? 1 - Math.exp(-dt / tau) : 0);
    this.lp += (m - this.lp) * ema(0.03);
    this.base += (this.lp - this.base) * ema(1.0);
    const d = this.lp - this.base;
    this.amp += (Math.abs(d) - this.amp) * ema(2.0);
    const thr = Math.max(this.cfg.minStd, 0.8 * this.amp);
    const period = this.smoothed ? 60 / this.smoothed : 0.33;
    const refractory = Math.max(0.25, 0.6 * period);
    if (!this.above && d > thr && t - this.lastStep >= refractory) {
      this.above = true;
      this.lastStep = t;
      return true;
    }
    if (this.above && d < thr * 0.3) this.above = false;
    return false;
  }
}
