// Fast in-browser tempo / beat estimator for Deezer previews that beat_this never saw (lane B).
// Pure DSP on a mono Float32Array, no Web Audio here (decode.ts renders the mono signal), so it runs in vitest.
//
// onset envelope (low band + full band log-energy flux) → autocorrelation tempo over 60–210 raw BPM
// → folding into the app's ranges (same rule as pipeline/analyse.py: 139–210 halved to 70–105 with
// 2 steps/beat, 100–139 full-time, 60–70 doubled, 70–100 half-time) → beat-grid phase from the onset
// envelope, refined by a linear fit on onset peaks → downbeats every 4 beats (bar phase from kick accents)
// → hookStart = loudest 4-bar window starting on a downbeat (≥ 3 s), energy from mean RMS.

export interface BeatAnalysis {
  ok: boolean;
  reason: string;
  duration: number;
  /** Tempo the engine uses (beats of `beats`). */
  bpm: number;
  stepsPerBeat: 1 | 2;
  /** Tempo found before folding (debug). */
  rawBpm: number;
  beats: number[];
  downbeats: number[];
  hookStart: number;
  /** 0–1, mapped from mean RMS in dBFS (-14 dB → 0, -5.5 dB → 1), comparable to catalog energy. */
  energy: number;
  meanRmsDb: number;
  calm: boolean;
  /** 0–1: max(share of grid beats on a clear onset, onset contrast of the grid vs chance). < 0.25 = rejected. */
  confidence: number;
}

export interface AnalyseOptions {
  /** Raw BPM search range before folding. */
  minBpm?: number;
  maxBpm?: number;
}

const FRAME_RATE = 172; // envelope frames per second (≈ 5.8 ms)
/** Flux peaks a little before the perceived beat: measured +16 ms against the beat_this catalog (50 tracks). */
const LATENCY_S = 0.016;




function normalise(v: Float32Array): Float32Array {
  let max = 0;
  for (const x of v) if (x > max) max = x;
  if (max > 0) for (let i = 0; i < v.length; i++) v[i] /= max;
  return v;
}

/** Subtract a moving average (adaptive threshold) and clamp at 0. */
function detrend(v: Float32Array, win: number): Float32Array {
  const out = new Float32Array(v.length);
  const pre = new Float64Array(v.length + 1);
  for (let i = 0; i < v.length; i++) pre[i + 1] = pre[i] + v[i];
  const h = Math.floor(win / 2);
  for (let i = 0; i < v.length; i++) {
    const a = Math.max(0, i - h);
    const b = Math.min(v.length, i + h + 1);
    out[i] = Math.max(0, v[i] - (pre[b] - pre[a]) / (b - a));
  }
  return out;
}

function interp(v: Float32Array | Float64Array, x: number): number {
  if (x < 0 || x > v.length - 1) return 0;
  const i = Math.floor(x);
  const f = x - i;
  return i + 1 < v.length ? v[i] * (1 - f) + v[i + 1] * f : v[i];
}

function blur(v: Float32Array): Float32Array {
  const out = new Float32Array(v.length);
  for (let i = 0; i < v.length; i++) {
    const a = v[i - 2] ?? 0;
    const b = v[i - 1] ?? 0;
    const c = v[i + 1] ?? 0;
    const d = v[i + 2] ?? 0;
    out[i] = 0.4 * v[i] + 0.2 * (b + c) + 0.1 * (a + d);
  }
  return out;
}

/** Fold a raw tempo into the app's ranges (mirrors pipeline/analyse.py). */
export function foldTempo(raw: number): { bpm: number; stepsPerBeat: 1 | 2 } {
  if (raw >= 139) return { bpm: raw / 2, stepsPerBeat: 2 };
  if (raw >= 100) return { bpm: raw, stepsPerBeat: 1 }; // 120–139 full-time (100–120: walking pace, still usable)
  if (raw >= 69.5) return { bpm: raw, stepsPerBeat: 2 };
  return { bpm: raw * 2, stepsPerBeat: 1 }; // beat on half tempo of a 120–140 track
}

/** In-place radix-2 FFT (re, im of length 2^k). */
function fft(re: Float64Array, im: Float64Array): void {
  const n = re.length;
  for (let i = 1, j = 0; i < n; i++) {
    let bit = n >> 1;
    for (; j & bit; bit >>= 1) j ^= bit;
    j ^= bit;
    if (i < j) {
      [re[i], re[j]] = [re[j], re[i]];
      [im[i], im[j]] = [im[j], im[i]];
    }
  }
  for (let len = 2; len <= n; len <<= 1) {
    const ang = (-2 * Math.PI) / len;
    const wr = Math.cos(ang);
    const wi = Math.sin(ang);
    for (let i = 0; i < n; i += len) {
      let cr = 1;
      let ci = 0;
      for (let j = 0; j < len / 2; j++) {
        const a = i + j;
        const b = a + len / 2;
        const xr = re[b] * cr - im[b] * ci;
        const xi = re[b] * ci + im[b] * cr;
        re[b] = re[a] - xr;
        im[b] = im[a] - xi;
        re[a] += xr;
        im[a] += xi;
        const t = cr * wr - ci * wi;
        ci = cr * wi + ci * wr;
        cr = t;
      }
    }
  }
}

/**
 * Onset envelope at FRAME_RATE: log-magnitude spectral flux over ~24 log-spaced bands (full band), and the
 * same flux restricted to < 160 Hz (kick). Also the frame RMS of the signal (for energy / hook).
 */
export function onsetEnvelope(
  x: Float32Array,
  sr: number,
): { env: Float32Array; low: Float32Array; rms: Float32Array; fps: number; bandLog: Float32Array; nBands: number } {
  const hop = Math.max(1, Math.round(sr / FRAME_RATE));
  const fps = sr / hop;
  let N = 256;
  while (N < sr * 0.046) N <<= 1; // ≈ 46 ms window
  const n = Math.max(0, Math.floor((x.length - N) / hop) + 1);
  const win = new Float64Array(N);
  for (let i = 0; i < N; i++) win[i] = 0.5 - 0.5 * Math.cos((2 * Math.PI * i) / N);
  // log-spaced band edges (bins) from 30 Hz to sr/2
  const binHz = sr / N;
  const edges: number[] = [];
  for (let f = 30; f < sr / 2; f *= 1.25) edges.push(Math.max(1, Math.round(f / binHz)));
  edges.push(N / 2);
  const bands = [...new Set(edges)];
  const lowTop = Math.max(2, Math.round(160 / binHz));
  const nb = bands.length - 1;
  const prev = new Float64Array(nb);
  let prevLow = 0;
  const env = new Float32Array(n);
  const low = new Float32Array(n);
  const rms = new Float32Array(n);
  const bandLog = new Float32Array(n * nb);
  const re = new Float64Array(N);
  const im = new Float64Array(N);
  for (let f = 0; f < n; f++) {
    const o = f * hop;
    let e = 0;
    for (let i = 0; i < N; i++) {
      const v = x[o + i];
      e += v * v;
      re[i] = v * win[i];
      im[i] = 0;
    }
    rms[f] = Math.sqrt(e / N);
    fft(re, im);
    let fl = 0;
    let lowMag = 0;
    for (let b = 0; b < nb; b++) {
      let m = 0;
      for (let k = bands[b]; k < bands[b + 1]; k++) m += Math.hypot(re[k], im[k]);
      const l = Math.log1p(100 * m);
      bandLog[f * nb + b] = l;
      if (f > 0) fl += Math.max(0, l - prev[b]);
      prev[b] = l;
    }
    for (let k = 1; k <= lowTop; k++) lowMag += Math.hypot(re[k], im[k]);
    const ll = Math.log1p(100 * lowMag);
    low[f] = f > 0 ? Math.max(0, ll - prevLow) : 0;
    prevLow = ll;
    env[f] = fl;
  }
  // frame f describes the window centred at f*hop + N/2: shift so env[i] ≈ time i/fps
  const shift = Math.round(N / 2 / hop);
  const shiftArr = (v: Float32Array) => {
    const out = new Float32Array(v.length + shift);
    out.set(v, shift);
    return out;
  };
  return {
    env: normalise(detrend(shiftArr(env), Math.round(fps * 0.4))),
    low: normalise(detrend(shiftArr(low), Math.round(fps * 0.4))),
    rms: shiftArr(rms),
    fps,
    bandLog: (() => {
      const out = new Float32Array((n + shift) * nb);
      out.set(bandLog, shift * nb);
      return out;
    })(),
    nBands: nb,
  };
}

export interface TempoCandidate {
  bpm: number;
  /** harmonic autocorrelation score (relative to ac(0)) */
  score: number;
}

/**
 * Raw tempo candidates (BPM) by autocorrelation of the onset envelope: harmonic sum ac(τ) + ½ac(2τ) + ¼ac(4τ)
 * with a mild log prior around 110 BPM. Returns the best peak first, then its 4:3 / 3:4 / 3:2 / 2:3 relatives
 * (the usual confusions on swung hip-hop), each re-peaked locally.
 */
export function tempoCandidates(env: Float32Array, fps: number, minBpm = 60, maxBpm = 210): TempoCandidate[] {
  const maxLag = Math.min(env.length - 1, Math.ceil((60 * fps * 4) / minBpm) + 2);
  const ac = new Float64Array(maxLag + 1);
  for (let l = 0; l <= maxLag; l++) {
    let s = 0;
    for (let i = 0; i + l < env.length; i++) s += env[i] * env[i + l];
    ac[l] = s / (env.length - l);
  }
  const ac0 = ac[0] || 1;
  const scoreAt = (bpm: number) => {
    const tau = (60 * fps) / bpm;
    const sc = (interp(ac, tau) + 0.5 * interp(ac, 2 * tau) + 0.25 * interp(ac, 4 * tau)) / ac0;
    const prior = Math.exp(-0.5 * (Math.log2(bpm / 110) / 1.2) ** 2);
    return sc * (0.7 + 0.3 * prior);
  };
  const peakAround = (center: number, width: number): TempoCandidate => {
    let best = { bpm: center, score: -1 };
    for (let b = center * (1 - width); b <= center * (1 + width); b += 0.05) {
      if (b < minBpm || b > maxBpm) continue;
      const sc = scoreAt(b);
      if (sc > best.score) best = { bpm: b, score: sc };
    }
    return best;
  };
  let top: TempoCandidate = { bpm: 0, score: -1 };
  for (let b = minBpm; b <= maxBpm; b += 0.1) {
    const sc = scoreAt(b);
    if (sc > top.score) top = { bpm: b, score: sc };
  }
  top = peakAround(top.bpm, 0.003);
  const out = [top];
  for (const r of [3 / 4, 4 / 3, 2 / 3, 3 / 2]) {
    let c = top.bpm * r;
    if (c < minBpm) c *= 2;
    if (c > maxBpm) c /= 2;
    if (c < minBpm || c > maxBpm) continue;
    const p = peakAround(c, 0.015);
    if (p.score > 0 && !out.some((o) => Math.abs(o.bpm / p.bpm - 1) < 0.02)) out.push(p);
  }
  return out;
}

/** Best raw tempo (BPM). */
export function estimateTempo(env: Float32Array, fps: number, minBpm = 60, maxBpm = 210): { bpm: number; strength: number } {
  const c = tempoCandidates(env, fps, minBpm, maxBpm)[0];
  return { bpm: c.bpm, strength: c.score };
}

function linearFit(xs: number[], ys: number[]): { a: number; b: number } {
  const n = xs.length;
  let sx = 0;
  let sy = 0;
  let sxx = 0;
  let sxy = 0;
  for (let i = 0; i < n; i++) {
    sx += xs[i];
    sy += ys[i];
    sxx += xs[i] * xs[i];
    sxy += xs[i] * ys[i];
  }
  const b = (n * sxy - sx * sy) / (n * sxx - sx * sx);
  return { a: (sy - b * sx) / n, b };
}

/** Peak of v near x (± w frames), sub-frame by parabolic interpolation. */
function peakNear(v: Float32Array, x: number, w: number): { pos: number; val: number } {
  const a = Math.max(1, Math.floor(x - w));
  const b = Math.min(v.length - 2, Math.ceil(x + w));
  let bi = -1;
  let bv = -1;
  for (let i = a; i <= b; i++)
    if (v[i] > bv) {
      bv = v[i];
      bi = i;
    }
  if (bi < 0) return { pos: x, val: 0 };
  const p = v[bi - 1];
  const q = v[bi];
  const r = v[bi + 1];
  const d = p - 2 * q + r;
  const off = d < 0 ? (0.5 * (p - r)) / d : 0;
  return { pos: bi + Math.max(-0.5, Math.min(0.5, off)), val: bv };
}

let DEBUG: ((d: Record<string, number>) => void) | null = null;
/** Debug hook (dev tools / calibration scripts). */
export function setBeatDebug(fn: ((d: Record<string, number>) => void) | null): void {
  DEBUG = fn;
}

const round3 = (t: number) => Math.round(t * 1000) / 1000;

interface GridFit {
  /** first beat (frames, in [0, period)) */
  a: number;
  /** frames per beat */
  period: number;
  /** share of grid beats with a clear onset */
  confidence: number;
  /** mean onset strength on the grid */
  strength: number;
  /** mean blurred onset on the grid / mean blurred onset everywhere (1 = no better than chance) */
  contrast: number;
}

/** Phase by comb search on the blurred envelope, then period + phase refined by a linear fit on onset peaks. */
function fitGrid(env: Float32Array, sm: Float32Array, fps: number, bpm: number): GridFit {
  let period = (60 * fps) / bpm;
  let a = 0;
  let bestScore = -1;
  for (let ph = 0; ph < period; ph += 0.25) {
    let s = 0;
    for (let t = ph; t < sm.length; t += period) s += interp(sm, t);
    if (s > bestScore) {
      bestScore = s;
      a = ph;
    }
  }
  let hits = 0;
  let total = 0;
  let sum = 0;
  for (let pass = 0; pass < 3; pass++) {
    const ks: number[] = [];
    const ps: number[] = [];
    hits = 0;
    total = 0;
    sum = 0;
    for (let k = 0; a + k * period < env.length - 1; k++) {
      const pk = peakNear(env, a + k * period, Math.max(2, period * 0.1));
      total++;
      sum += interp(sm, a + k * period);
      if (pk.val > 0.15) {
        hits++;
        ks.push(k);
        ps.push(pk.pos);
      }
    }
    if (ks.length < 8) break;
    const fit = linearFit(ks, ps);
    if (!(fit.b > 0) || Math.abs(fit.b / period - 1) > 0.02) break;
    period = fit.b;
    a = ((fit.a % period) + period) % period;
  }
  let all = 0;
  for (const v of sm) all += v;
  const strength = total ? sum / total : 0;
  const contrast = all > 0 ? strength / (all / sm.length) : 0;
  return { a, period, confidence: total ? hits / total : 0, strength, contrast };
}

function zscore(v: number[]): number[] {
  const m = v.reduce((s, x) => s + x, 0) / (v.length || 1);
  const sd = Math.sqrt(v.reduce((s, x) => s + (x - m) ** 2, 0) / (v.length || 1)) || 1;
  return v.map((x) => (x - m) / sd);
}

/** Full analysis of a mono signal. */
export function analyseSamples(x: Float32Array, sr: number, opts: AnalyseOptions = {}): BeatAnalysis {
  const duration = x.length / sr;
  const fail = (reason: string, extra: Partial<BeatAnalysis> = {}): BeatAnalysis => ({
    ok: false,
    reason,
    duration: round3(duration),
    bpm: 0,
    stepsPerBeat: 2,
    rawBpm: 0,
    beats: [],
    downbeats: [],
    hookStart: 0,
    energy: 0,
    meanRmsDb: -120,
    calm: false,
    confidence: 0,
    ...extra,
  });
  if (duration < 8) return fail('clip too short');
  const { env, low, rms, fps, bandLog, nBands } = onsetEnvelope(x, sr);
  let envSum = 0;
  for (const v of env) envSum += v;
  if (!(envSum > 0)) return fail('silent');

  const sm = blur(env);
  // tempo: autocorrelation candidates, decided by how well each beat grid sits on the onsets
  const cands = tempoCandidates(env, fps, opts.minBpm ?? 60, opts.maxBpm ?? 210);
  const topScore = cands[0].score || 1;
  let best: { raw: number; fit: GridFit; score: number } | null = null;
  for (const c of cands) {
    const fit = fitGrid(env, sm, fps, c.bpm);
    const score = (c.score / topScore) * (0.35 + fit.strength) * (0.5 + fit.confidence);
    // the autocorrelation winner is kept unless a relative clearly fits the onsets better
    if (!best || score > best.score * 1.12) best = { raw: (60 * fps) / fit.period, fit, score };
  }
  const { fit } = best!;
  const rawBpm = best!.raw;
  const folded = foldTempo(rawBpm);
  // grid confidence: share of beats on a clear onset, or how far the grid beats chance (sparse trap kicks)
  const confidence = Math.max(fit.confidence, Math.min(1, Math.max(0, (fit.contrast - 1.5) / 5)));
  if (DEBUG) DEBUG({ hits: fit.confidence, contrast: fit.contrast });

  // raw beat grid (frames)
  const raw: number[] = [];
  for (let t = fit.a; t / fps < duration - 0.01; t += fit.period) raw.push(t);
  const w = Math.max(2, fit.period * 0.1);
  const kick = raw.map((f) => peakNear(low, f, w).val);
  const onset = raw.map((f) => peakNear(env, f, w).val);
  // spectral novelty: band log-magnitude change between the beat before and the beat after
  const nb = nBands;
  const nFrames = bandLog.length / nb;
  const novelty = raw.map((f) => {
    const c = Math.round(f);
    const h = Math.max(4, Math.round(fit.period * (folded.stepsPerBeat === 2 && rawBpm >= 139 ? 2 : 1)));
    if (c - h < 0 || c + h >= nFrames) return 0;
    let d = 0;
    for (let b = 0; b < nb; b++) {
      let before = 0;
      let after = 0;
      for (let i = 1; i <= h; i++) {
        before += bandLog[(c - i) * nb + b];
        after += bandLog[(c + i - 1) * nb + b];
      }
      d += Math.abs(after - before) / h;
    }
    return d;
  });
  const zk = zscore(kick);
  const zo = zscore(onset);
  const zn = zscore(novelty);
  const accent = raw.map((_, i) => zk[i] + 0.3 * zo[i] + 0.6 * zn[i]);

  // engine beats: every other raw beat when halved (kick parity), in-between beats when doubled
  let beatsF: number[];
  let barPhase = 0;
  const meanEvery = (arr: number[], start: number, step: number) => {
    let s = 0;
    let n = 0;
    for (let i = start; i < arr.length; i += step) {
      s += arr[i];
      n++;
    }
    return n ? s / n : -Infinity;
  };
  if (rawBpm >= 139) {
    // 8 raw phases = parity × bar phase
    let q = 0;
    let qBest = -Infinity;
    for (let p = 0; p < 8; p++) {
      const m = meanEvery(accent, p, 8) + 0.5 * meanEvery(zk, p % 2, 2);
      if (m > qBest) {
        qBest = m;
        q = p;
      }
    }
    beatsF = raw.filter((_, i) => i % 2 === q % 2);
    barPhase = Math.floor(q / 2);
  } else {
    beatsF = raw;
    if (rawBpm < 69.5) {
      beatsF = [];
      for (let i = 0; i < raw.length; i++) {
        beatsF.push(raw[i]);
        if (i + 1 < raw.length) beatsF.push((raw[i] + raw[i + 1]) / 2);
        else if (raw[i] + fit.period / 2 < (duration - 0.01) * fps) beatsF.push(raw[i] + fit.period / 2);
      }
    }
    const acc = rawBpm < 69.5 ? beatsF.map((_, i) => (i % 2 === 0 ? accent[i / 2] : -1)) : accent;
    let pBest = -Infinity;
    for (let p = 0; p < 4; p++) {
      const m = meanEvery(acc, p, 4);
      if (m > pBest) {
        pBest = m;
        barPhase = p;
      }
    }
  }
  const period = rawBpm >= 139 ? fit.period * 2 : rawBpm < 69.5 ? fit.period / 2 : fit.period;
  const bpm = (60 * fps) / period;
  const beats = beatsF.map((f) => round3(f / fps + LATENCY_S)).filter((t) => t >= 0 && t < duration - 0.01);
  if (beats.length < 16) return fail('too few beats', { rawBpm, bpm, confidence });
  const downbeats: number[] = [];
  for (let i = barPhase; i < beats.length; i += 4) downbeats.push(beats[i]);
  if (downbeats.length < 8) return fail(`only ${downbeats.length} downbeats`, { rawBpm, bpm, confidence });

  // hook: loudest 4-bar RMS window starting on a downbeat ≥ 3 s that fits in the clip
  const bar = (4 * 60) / bpm;
  const meanRms = (t0: number, t1: number) => {
    const i0 = Math.max(0, Math.floor(t0 * fps));
    const i1 = Math.min(rms.length, Math.ceil(t1 * fps));
    let s = 0;
    for (let i = i0; i < i1; i++) s += rms[i] * rms[i];
    return i1 > i0 ? Math.sqrt(s / (i1 - i0)) : 0;
  };
  let hookStart = -1;
  let hookBest = -1;
  for (const d of downbeats) {
    if (d < 3 || d + 4 * bar > duration + 0.05) continue;
    const m = meanRms(d, d + 4 * bar);
    if (m > hookBest * 1.01) {
      hookBest = m;
      hookStart = d;
    }
  }
  if (hookStart < 0) hookStart = downbeats.find((d) => d >= 3) ?? downbeats[0];

  const core = meanRms(1.5, duration - 1.5);
  const meanRmsDb = core > 0 ? 20 * Math.log10(core) : -120;
  // calibrated on the catalog (whose energy is min–max normalised mean RMS): -14 dBFS → 0, -5.5 dBFS → 1
  const energy = Math.round(Math.max(0, Math.min(1, (meanRmsDb + 14) / 8.5)) * 1000) / 1000;
  const stepsPerBeat = folded.stepsPerBeat;
  const calm = stepsPerBeat === 2 && bpm <= 82 && energy < 0.35;
  const ok = confidence >= 0.25;
  return {
    ok,
    reason: ok ? '' : `weak beat grid (${confidence.toFixed(2)})`,
    duration: round3(duration),
    bpm: Math.round(bpm * 10) / 10,
    stepsPerBeat,
    rawBpm: Math.round(rawBpm * 10) / 10,
    beats,
    downbeats,
    hookStart,
    energy,
    meanRmsDb: Math.round(meanRmsDb * 10) / 10,
    calm,
    confidence: Math.round(confidence * 100) / 100,
  };
}
