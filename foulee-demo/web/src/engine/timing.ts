// Pure beat-grid / scheduling math (unit-tested in timing.test.ts).
import type { Track } from './types';

export interface GridBeat {
  /** context time (or any absolute time base) */
  time: number;
  isDownbeat: boolean;
}

/** For each beat of a track, is it a downbeat? Falls back to every 4th beat. */
export function markDownbeats(track: Pick<Track, 'beats' | 'downbeats'>, tol = 0.05): boolean[] {
  const { beats, downbeats } = track;
  if (!downbeats.length) return beats.map((_, i) => i % 4 === 0);
  let j = 0;
  return beats.map((b) => {
    while (j < downbeats.length && downbeats[j] < b - tol) j++;
    return j < downbeats.length && Math.abs(downbeats[j] - b) <= tol;
  });
}

function median(xs: number[]): number {
  if (!xs.length) return NaN;
  const s = [...xs].sort((a, b) => a - b);
  const m = s.length >> 1;
  return s.length % 2 ? s[m] : (s[m - 1] + s[m]) / 2;
}

function diffs(xs: number[]): number[] {
  const out: number[] = [];
  for (let i = 1; i < xs.length; i++) out.push(xs[i] - xs[i - 1]);
  return out;
}

/** Seconds per beat (median beat interval, fallback 60/bpm). */
export function beatPeriod(track: Pick<Track, 'beats' | 'bpm'>): number {
  const m = median(diffs(track.beats));
  return Number.isFinite(m) && m > 0.2 && m < 2 ? m : 60 / track.bpm;
}

/** Seconds per bar (median downbeat interval, fallback 4 beats). */
export function barDuration(track: Pick<Track, 'beats' | 'downbeats' | 'bpm'>): number {
  const m = median(diffs(track.downbeats));
  const p = beatPeriod(track);
  return Number.isFinite(m) && m > p * 1.5 && m < p * 8 ? m : 4 * p;
}

/**
 * Where the incoming track starts (track time, s): its hookStart for sprint,
 * otherwise its first downbeat ≥ minStart.
 */
export function incomingOffset(
  track: Pick<Track, 'beats' | 'downbeats' | 'hookStart' | 'duration'>,
  useHook: boolean,
  minStart = 0.5,
): number {
  if (useHook && track.hookStart > 0 && track.hookStart < track.duration - 4) return track.hookStart;
  const d = track.downbeats.find((x) => x >= minStart);
  if (d !== undefined) return d;
  const b = track.beats.find((x) => x >= minStart);
  return b ?? minStart;
}

/** First downbeat at or after `after`. */
export function nextDownbeat(beats: GridBeat[], after: number): GridBeat | null {
  for (const b of beats) if (b.isDownbeat && b.time >= after) return b;
  return null;
}

export interface CountdownPlan {
  /** times of "trois", "deux", "un" */
  counts: [number, number, number];
  /** time of "go" = the downbeat where the hook starts */
  go: number;
  /** beats between two counts (1 = consecutive beats, 2 = every other beat…) */
  stride: number;
}

export interface CountdownOptions {
  /** first count at least this far after `now` (s) */
  minLead?: number;
  /** spoken length of "3", "2", "1" (s): each must end before the next count */
  durs?: [number, number, number];
  /** silence kept between the end of a count and the next one (s) */
  gap?: number;
  /** strides to try, in order of preference */
  strides?: number[];
  /** never place the first count before this time (e.g. a transition still landing) */
  earliest?: number;
}

/**
 * Sprint countdown: "3, 2, 1" on beats `stride` apart and "go" on the downbeat
 * after them. The first count is ≥ minLead after `now`. With `durs`, a stride
 * is only accepted when each count finishes (plus `gap`) before the next one is
 * due, so long clips on short beats never overlap: the smallest stride that
 * fits wins. `beats` must be sorted. Returns null when nothing fits.
 */
export function planCountdown(
  beats: GridBeat[],
  now: number,
  minLeadOrOpts: number | CountdownOptions = 0.3,
): CountdownPlan | null {
  const o: CountdownOptions = typeof minLeadOrOpts === 'number' ? { minLead: minLeadOrOpts } : minLeadOrOpts;
  const minLead = o.minLead ?? 0.3;
  const gap = o.gap ?? 0.04;
  const strides = o.strides ?? [1];
  const from = Math.max(now + minLead, o.earliest ?? -Infinity);
  for (const k of strides) {
    for (let i = 3 * k; i < beats.length; i++) {
      if (!beats[i].isDownbeat) continue;
      const t = [beats[i - 3 * k].time, beats[i - 2 * k].time, beats[i - k].time, beats[i].time];
      if (t[0] < from - 1e-9) continue;
      if (o.durs && !o.durs.every((d, j) => t[j] + d + gap <= t[j + 1] + 1e-9)) continue;
      return { counts: [t[0], t[1], t[2]], go: t[3], stride: k };
    }
  }
  return null;
}

export interface CountdownClips<K extends string = string> {
  key: K;
  /** spoken length of "3", "2", "1" */
  durs: [number, number, number];
  /** strides to try with these clips (default [1, 2]) */
  strides?: number[];
}

/**
 * Pick the first clip set (in preference order) that fits the beat grid, and
 * its plan: e.g. the coach's own clips on consecutive beats, then the coach's
 * clips every 2 beats, then the shared short clips, then beeps.
 */
export function chooseCountdown<K extends string>(
  beats: GridBeat[],
  now: number,
  sets: CountdownClips<K>[],
  base: Omit<CountdownOptions, 'durs' | 'strides'> = {},
): { plan: CountdownPlan; key: K } | null {
  for (const set of sets) {
    const plan = planCountdown(beats, now, { ...base, durs: set.durs, strides: set.strides ?? [1, 2] });
    if (plan) return { plan, key: set.key };
  }
  return null;
}

/**
 * Where the speech is inside a clip: first/last sample above `threshold`
 * (absolute amplitude), in seconds. Lets the engine skip leading/trailing
 * silence so the consonant lands on the beat and the real length is known.
 */
export function speechBounds(
  samples: ArrayLike<number>,
  sampleRate: number,
  threshold = 0.02,
): { start: number; end: number } {
  let a = -1;
  let b = -1;
  for (let i = 0; i < samples.length; i++) {
    if (Math.abs(samples[i]) >= threshold) {
      if (a < 0) a = i;
      b = i;
    }
  }
  if (a < 0) return { start: 0, end: samples.length / sampleRate };
  // keep ~10 ms before the onset and ~40 ms of tail
  const start = Math.max(0, a / sampleRate - 0.01);
  const end = Math.min(samples.length / sampleRate, (b + 1) / sampleRate + 0.04);
  return { start, end };
}

/**
 * Extend a grid past its last beat with a constant period (used when a track is
 * about to end and we still need beats to schedule on). Downbeat every
 * `beatsPerBar` beats, continuing from the last known downbeat.
 */
export function extendGrid(beats: GridBeat[], period: number, until: number, beatsPerBar = 4): GridBeat[] {
  const out = [...beats];
  if (!out.length || period <= 0) return out;
  let lastDown = -1;
  for (let i = out.length - 1; i >= 0; i--) {
    if (out[i].isDownbeat) {
      lastDown = i;
      break;
    }
  }
  let sinceDown = lastDown >= 0 ? out.length - 1 - lastDown : 0;
  let t = out[out.length - 1].time;
  while (t + period <= until) {
    t += period;
    sinceDown++;
    const isDownbeat = sinceDown % beatsPerBar === 0;
    out.push({ time: t, isDownbeat });
  }
  return out;
}

/** Equal-power fade samples, n+1 points from 0..1 (dir 'in') or 1..0 ('out'). */
export function equalPowerCurve(n: number, dir: 'in' | 'out'): number[] {
  const out: number[] = [];
  for (let i = 0; i <= n; i++) {
    const x = i / n;
    out.push(dir === 'in' ? Math.sin((x * Math.PI) / 2) : Math.cos((x * Math.PI) / 2));
  }
  return out;
}

/** Midpoints between beats + the beats themselves (2 steps per beat), sorted. */
export function halfBeatTimes(beatTimes: number[]): number[] {
  const out: number[] = [];
  for (let i = 0; i < beatTimes.length; i++) {
    out.push(beatTimes[i]);
    if (i + 1 < beatTimes.length) out.push((beatTimes[i] + beatTimes[i + 1]) / 2);
  }
  return out;
}

export function smoothstep(k: number): number {
  const x = Math.min(1, Math.max(0, k));
  return x * x * (3 - 2 * x);
}
