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
  /**
   * Random source for the shuffle: when given, the pick is drawn uniformly among the tracks whose score is
   * within SHUFFLE_BAND of the best one (equally good BPM matches rotate). Without it the pick is
   * deterministic (best score, lowest id on ties).
   */
  rand?: () => number;
  /**
   * Tracks already played this session, oldest first (repeats allowed). A played track is never picked
   * again while an unplayed one fits the tempo (within NO_REPEAT_WINDOW); once every fitting track has been
   * played, the least recently played fitting track comes back.
   */
  played?: number[];
}

/** Score band (≈ 2.5 % tempo error) inside which tracks count as equally good and are shuffled. */
export const SHUFFLE_BAND = 0.25;
/**
 * No-repeat: an unplayed track this far from the target cadence (relative) still beats a repeat.
 * Beyond it the music would no longer follow the runner, so a least-recently played fitting track wins.
 */
export const NO_REPEAT_WINDOW = 0.08;

/** Lower is better. Exposed for tests/debugging. */
export function scoreTrack(t: Track, o: PickOptions, recent: Set<number>): number {
  const cad = trackCadence(t);
  let s = tempoError(cad, o.targetPace) * 10; // 4 % off → +0.4
  if (recent.has(t.id)) s += 1;
  if (t.priority) s -= t.priority === 2 ? 0.2 : 0.08;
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
 * - never a track already played this session while an unplayed one fits (see PickOptions.played)
 * - candidates whose cadence is within ±tolerance of targetPace (falls back to the closest if none)
 * - prefers tracks not in the last RECENT_COUNT played
 * - recup prefers `calm`, sprint prefers high energy at/above target
 * - with `rand`: shuffled among the candidates within SHUFFLE_BAND of the best score
 */
export function pickTrack(catalog: Track[], o: PickOptions): Track | null {
  if (catalog.length === 0) return null;
  let pool = o.excludeId != null ? catalog.filter((t) => t.id !== o.excludeId) : catalog;
  if (pool.length === 0) pool = catalog;

  const tol = o.tolerance ?? (o.mode === 'recup' ? RECUP_TOLERANCE : TEMPO_TOLERANCE);
  const err = (t: Track) => tempoError(trackCadence(t), o.targetPace);

  // no repeats within the session
  if (o.played?.length) {
    const lastPlayed = new Map<number, number>();
    o.played.forEach((id, i) => lastPlayed.set(id, i));
    const fresh = pool.filter((t) => !lastPlayed.has(t.id));
    const window = Math.max(tol, NO_REPEAT_WINDOW);
    if (fresh.some((t) => err(t) <= window)) {
      pool = fresh;
    } else {
      // every fitting track was played: the least recently played fitting ones come back
      const fitting = pool.filter((t) => err(t) <= window);
      if (fitting.length) {
        const oldest = Math.min(...fitting.map((t) => lastPlayed.get(t.id) ?? -1));
        pool = fitting.filter((t) => (lastPlayed.get(t.id) ?? -1) === oldest);
      } else if (fresh.length) {
        pool = fresh; // nothing fits the tempo at all: at least don't repeat
      }
    }
  }

  let candidates = pool.filter((t) => err(t) <= tol);
  if (candidates.length === 0) {
    const best = Math.min(...pool.map(err));
    candidates = pool.filter((t) => err(t) <= best + 0.02);
  }

  const recent = new Set((o.recent ?? []).slice(-RECENT_COUNT));
  const scored = candidates.map((t) => ({ t, s: scoreTrack(t, o, recent) }));
  const bestScore = Math.min(...scored.map((x) => x.s));
  if (o.rand) {
    const band = scored.filter((x) => x.s <= bestScore + SHUFFLE_BAND).sort((a, b) => a.t.id - b.t.id);
    const i = Math.min(band.length - 1, Math.floor(o.rand() * band.length));
    return band[i].t;
  }
  let bestTrack: Track | null = null;
  for (const { t, s } of scored) {
    if (Math.abs(s - bestScore) <= 1e-9 && (!bestTrack || t.id < bestTrack.id)) bestTrack = t;
  }
  return bestTrack;
}

/** Small seedable PRNG (mulberry32) so tests (and replays) can inject a reproducible shuffle. */
export function seededRandom(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/**
 * Opening track: a weighted random draw among the tracks that fit the start cadence, so a session never
 * starts on the same song twice in a row. `avoid` = recent openers (skipped while others fit).
 * Hand-picked tracks weigh ×3, classics ×1.8, and energy helps a little.
 */
export function pickOpener(catalog: Track[], o: PickOptions, avoid: number[] = [], rand: () => number = Math.random): Track | null {
  if (catalog.length === 0) return null;
  const tol = Math.max(o.tolerance ?? TEMPO_TOLERANCE, 0.06);
  const err = (t: Track) => tempoError(trackCadence(t), o.targetPace);
  let cands = catalog.filter((t) => err(t) <= tol && (o.mode !== 'recup' || t.calm));
  if (cands.length < 3) {
    const sorted = [...catalog].sort((a, b) => err(a) - err(b));
    cands = sorted.slice(0, Math.min(6, sorted.length));
  }
  const fresh = cands.filter((t) => !avoid.includes(t.id));
  if (fresh.length) cands = fresh;
  const w = (t: Track) => (t.priority === 2 ? 3 : t.priority === 1 ? 1.8 : 1) * (0.7 + 0.6 * t.energy);
  const total = cands.reduce((a, t) => a + w(t), 0);
  let r = rand() * total;
  for (const t of cands) {
    r -= w(t);
    if (r <= 0) return t;
  }
  return cands[cands.length - 1];
}
