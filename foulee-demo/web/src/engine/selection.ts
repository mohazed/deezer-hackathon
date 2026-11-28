// Pure track-selection logic (unit-tested in selection.test.ts).
// Everything is expressed in *cadence* (steps/min): cadence = bpm × stepsPerBeat.
import type { Mode, Track } from './types';

/** |cadence − pace| / pace above this → change track. */
export const TEMPO_TOLERANCE = 0.04;
/** Récup accepts a wider window so calm tracks qualify. */
export const RECUP_TOLERANCE = 0.1;
/** Number of most recently played tracks to avoid. */
export const RECENT_COUNT = 10;

/** stepsPerBeat of a track (default 2 = half-time hip-hop). */
export function stepsOf(t: Pick<Track, 'stepsPerBeat'> | null | undefined): 1 | 2 {
  return t?.stepsPerBeat === 1 ? 1 : 2;
}

/** Steps per minute this track implies. */
export function trackCadence(t: Pick<Track, 'bpm' | 'stepsPerBeat'>): number {
  return t.bpm * stepsOf(t);
}

/** Half-time target bpm for a pace (legacy helper). */
export function targetBpmForPace(pace: number, stepsPerBeat: 1 | 2 = 2): number {
  return pace / stepsPerBeat;
}

export function matchRatio(pace: number, bpm: number, stepsPerBeat: 1 | 2 = 2): number {
  return pace / (bpm * stepsPerBeat);
}

/** Relative distance between two cadences (or two bpms). */
export function tempoError(value: number, target: number): number {
  return Math.abs(value - target) / target;
}

/** True when the track matches the pace within tolerance. */
export function isMatched(pace: number, bpm: number, tol = TEMPO_TOLERANCE, stepsPerBeat: 1 | 2 = 2): boolean {
  return Math.abs(bpm * stepsPerBeat - pace) / pace <= tol;
}

export function trackMatches(pace: number, t: Pick<Track, 'bpm' | 'stepsPerBeat'>, tol = TEMPO_TOLERANCE): boolean {
  return isMatched(pace, t.bpm, tol, stepsOf(t));
}

export interface PickOptions {
  /** target cadence in steps/min */
  targetPace: number;
  mode: Mode;
  /** Track ids, most recent last. */
  recent?: number[];
  /** Never pick this id unless it is the only track. */
  excludeId?: number | null;
  tolerance?: number;
  /** Random source: small score jitter so equally good tracks rotate instead of always the same one. */
  rand?: () => number;
}

/** Lower is better. Exposed for tests/debugging. */
export function scoreTrack(t: Track, o: PickOptions, recent: Set<number>): number {
  const cad = trackCadence(t);
  let s = tempoError(cad, o.targetPace) * 10; // 4 % off → +0.4
  if (recent.has(t.id)) s += 1;
  if (o.rand) s += o.rand() * 0.25;
  switch (o.mode) {
    case 'recup':
      s += t.calm ? 0 : 0.8;
      s += t.energy * 0.5;
      break;
    case 'sprint':
      // highest energy at or slightly above target
      s -= t.energy * 1.5;
      if (cad < o.targetPace * 0.995) s += 0.6;
      if (t.calm) s += 1;
      break;
    default:
      if (t.calm) s += 0.3;
  }
  return s;
}

/**
 * Choose the next track.
 * - candidates whose cadence is within ±tolerance of targetPace (falls back to the closest if none)
 * - prefers tracks not in the last RECENT_COUNT played
 * - recup prefers `calm`, sprint prefers high energy at/above target
 */
export function pickTrack(catalog: Track[], o: PickOptions): Track | null {
  if (catalog.length === 0) return null;
  let pool = o.excludeId != null ? catalog.filter((t) => t.id !== o.excludeId) : catalog;
  if (pool.length === 0) pool = catalog;

  const tol = o.tolerance ?? (o.mode === 'recup' ? RECUP_TOLERANCE : TEMPO_TOLERANCE);
  const err = (t: Track) => tempoError(trackCadence(t), o.targetPace);
  let candidates = pool.filter((t) => err(t) <= tol);
  if (candidates.length === 0) {
    const best = Math.min(...pool.map(err));
    candidates = pool.filter((t) => err(t) <= best + 0.02);
  }

  const recent = new Set((o.recent ?? []).slice(-RECENT_COUNT));
  let bestTrack: Track | null = null;
  let bestScore = Infinity;
  for (const t of candidates) {
    const s = scoreTrack(t, o, recent);
    if (s < bestScore - 1e-9 || (Math.abs(s - bestScore) <= 1e-9 && bestTrack && t.id < bestTrack.id)) {
      bestScore = s;
      bestTrack = t;
    }
  }
  return bestTrack;
}
