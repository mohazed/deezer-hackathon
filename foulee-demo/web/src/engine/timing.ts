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
}

/**
 * Sprint countdown: the next downbeat D that has 3 beats before it, the first
 * of which is at least `minLead` after `now`. `beats` must be sorted and contiguous.
 */
export function planCountdown(beats: GridBeat[], now: number, minLead = 0.3): CountdownPlan | null {
  for (let i = 3; i < beats.length; i++) {
    if (!beats[i].isDownbeat) continue;
    if (beats[i - 3].time >= now + minLead) {
      return { counts: [beats[i - 3].time, beats[i - 2].time, beats[i - 1].time], go: beats[i].time };
    }
  }
  return null;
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
