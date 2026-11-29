// Track lengths. Audible previews play once, as they are (MAX_REPEATS = 0: no loop, no repeat). The loop
// machinery below only serves the muted preview that keeps time under a full Deezer song: a 4- or 8-bar
// phrase around the hook, cut exactly on downbeats so the loop is seamless and stays on the beat grid. No audio is copied:
// the run engine loops the AudioBufferSource (loopStart/loopEnd), the gym player jumps back one loop.
// targetLength still rates how long a track deserves (hype × session moment); with previews it no longer
// stretches anything (a longer session simply plays more distinct tracks).
//
// "Virtual" time = time in the extended track (what the engine schedules against).
// "Buffer" time  = time in the real preview file.
import type { Track } from './types';

export interface TrackLoop {
  /** buffer times of the looped phrase (two downbeats) */
  start: number;
  end: number;
  /** how many extra times the phrase plays */
  repeats: number;
}

/** Where the session is when a track starts: shapes how long that track plays. */
export interface LengthContext {
  /** 'effort' = sprint / interval effort / gym set, 'recup' = recovery / warm-up / cool-down / gym rest */
  phase?: 'effort' | 'recup' | 'steady';
  /** 0..1 through the session (null/undefined = unknown, e.g. a free run) */
  progress?: number | null;
  /** jitter source; default: a per-track hash, so the same call gives the same length */
  rand?: () => number;
}

type HypeFields = Pick<Track, 'energy'> & Partial<Pick<Track, 'hookStart' | 'moods' | 'calm'>>;

/** 0..1 "hype" of a track: energy first, a clear hook and pump-up moods add, calm tracks lose. */
export function hypeScore(t: HypeFields): number {
  let h = t.energy ?? 0.5;
  if ((t.hookStart ?? 0) > 0) h += 0.05;
  const moods = t.moods ?? [];
  if (moods.includes('energie') || moods.includes('motivation')) h += 0.05;
  if (t.calm) h -= 0.15;
  return Math.max(0, Math.min(1, h));
}

const lerp = (a: number, b: number, x: number) => a + (b - a) * Math.max(0, Math.min(1, x));

/** Base length (s) from hype alone: weak 35–45 s, mid 50–70 s, bangers 75–110 s. */
export function baseLength(hype: number): number {
  if (hype < 0.45) return lerp(35, 45, hype / 0.45);
  if (hype < 0.75) return lerp(50, 70, (hype - 0.45) / 0.3);
  return lerp(75, 110, (hype - 0.75) / 0.25);
}

function hashRand(id: number): () => number {
  let h = Math.abs(Math.imul(id | 0, 2654435761)) >>> 0;
  return () => {
    h = (Math.imul(h ^ (h >>> 15), 2246822519) + 0x9e3779b9) >>> 0;
    return h / 4294967296;
  };
}

/** Shortest and longest track the engine will make (s). */
export const MIN_LENGTH = 30;
/**
 * Audible 30 s previews are NEVER looped: each plays once (≈ 30 s), then the next distinct track comes.
 * (Callers that only use the preview as a silent clock under a full Deezer song pass their own maxRepeats.)
 */
export const MAX_REPEATS = 0;
/** Below this hype a preview plays once, as it is (no loop). */
export const LOOP_HYPE = 0.6;
export const MAX_LENGTH = 120;

/**
 * Length the track should play for (s). Depends on the music (hype), on the session (a banger stays longer
 * during an effort and near the end, a recovery settles on calmer medium lengths) and on some jitter so the
 * changes never feel periodic, like a TikTok feed.
 */
export function targetLength(t: Pick<Track, 'id' | 'energy'> & Partial<HypeFields>, ctx: LengthContext = {}): number {
  const hype = hypeScore(t);
  // previews are 30 s: only strong tracks get their hook once more, the others play once and make way
  if (hype < LOOP_HYPE) return MIN_LENGTH;
  let len = baseLength(hype);
  if (ctx.phase === 'effort') {
    // keep the energy: hype tracks ride the whole effort, weak ones make way quickly
    len *= hype >= 0.6 ? 1.15 : 0.85;
  } else if (ctx.phase === 'recup') {
    // calmer and medium: pull everything towards ~55 s, no 2-minute banger in a recovery
    len = Math.min(70, 0.5 * len + 0.5 * 55);
  }
  const p = ctx.progress;
  if (p != null && p >= 0.75 && hype >= 0.7 && ctx.phase !== 'recup') len *= 1 + 0.6 * (p - 0.75); // up to +15 % at the end
  const r = (ctx.rand ?? hashRand(t.id))();
  len *= 0.88 + 0.24 * r; // ±12 %
  return Math.round(Math.max(MIN_LENGTH, Math.min(MAX_LENGTH, len)));
}

/** Pick the phrase to loop: 8 bars (else 4) starting at the hook's downbeat, ending ≥ 1 bar before the end. */
export function chooseLoop(t: Pick<Track, 'downbeats' | 'hookStart' | 'duration'>, bufferDur: number, target: number, maxRepeats = MAX_REPEATS): TrackLoop | null {
  const ds = t.downbeats;
  const dur = Math.min(t.duration || bufferDur, bufferDur);
  if (ds.length < 6 || target <= dur + 4) return null;
  const bar = (ds[ds.length - 1] - ds[0]) / (ds.length - 1);
  const latest = dur - Math.max(1, bar) - 0.1;
  let h = ds.findIndex((d) => d >= (t.hookStart > 0 ? t.hookStart - 0.05 : dur * 0.3));
  if (h < 0) h = Math.floor(ds.length / 3);
  for (const bars of [8, 4]) {
    for (let i = Math.min(h, ds.length - 1 - bars); i >= 1; i--) {
      const end = ds[i + bars];
      if (end === undefined || end > latest) continue;
      const len = end - ds[i];
      if (len < 4) break;
      const repeats = Math.max(0, Math.min(maxRepeats, Math.round((target - dur) / len)));
      return repeats > 0 ? { start: ds[i], end, repeats } : null;
    }
  }
  return null;
}

/** Virtual → buffer time. */
export function toBufferTime(v: number, lp: TrackLoop | null | undefined): number {
  if (!lp || v < lp.end) return v;
  const L = lp.end - lp.start;
  if (v < lp.end + lp.repeats * L) return lp.start + ((v - lp.end) % L);
  return v - lp.repeats * L;
}

/** The extended track (beats, downbeats, duration in virtual time) and its loop, or the track as is. */
export function extendTrack(track: Track, bufferDur: number, target: number = targetLength(track), maxRepeats = MAX_REPEATS): { track: Track; loop: TrackLoop | null } {
  const lp = chooseLoop(track, bufferDur, target, maxRepeats);
  if (!lp) return { track, loop: null };
  const L = lp.end - lp.start;
  const eps = 1e-3;
  const expand = (xs: number[]) => {
    const out = xs.filter((x) => x < lp.end - eps);
    const inLoop = xs.filter((x) => x >= lp.start - eps && x < lp.end - eps);
    for (let r = 1; r <= lp.repeats; r++) for (const x of inLoop) out.push(x + r * L);
    for (const x of xs) if (x >= lp.end - eps) out.push(x + lp.repeats * L);
    return out;
  };
  const dur = Math.min(track.duration || bufferDur, bufferDur);
  return {
    track: { ...track, beats: expand(track.beats), downbeats: expand(track.downbeats), duration: dur + lp.repeats * L },
    loop: lp,
  };
}

/**
 * Length when the full song plays through the Deezer SDK (the muted preview only keeps time): 30 s to
 * 1:30 of the song's best-known part, longer for bangers, never a change every 30 s.
 */
export const FULL_MIN = 30;
export const FULL_MAX = 90;
export function fullTrackLength(t: Pick<Track, 'id' | 'energy'> & Partial<HypeFields>, ctx: LengthContext = {}): number {
  const hype = hypeScore(t);
  let len = 45 + 45 * hype; // 0:45 → 1:30
  if (ctx.phase === 'effort' && hype >= 0.6) len += 10;
  if (ctx.phase === 'recup') len = Math.min(len, 70);
  const r = (ctx.rand ?? hashRand(t.id))();
  len *= 0.8 + 0.3 * r; // jitter, can drop to ~35 s for a weak track
  return Math.round(Math.max(FULL_MIN, Math.min(FULL_MAX, len)));
}
