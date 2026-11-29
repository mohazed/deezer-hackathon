// Pure track picking for the gym session.
import type { Track } from '../engine/types';

/** High-energy tracks for sets, most energetic first. Falls back to all tracks. */
export function setTracks(tracks: Track[]): Track[] {
  const pool = tracks.filter((t) => !t.calm);
  return [...(pool.length ? pool : tracks)].sort((a, b) => b.energy - a.energy);
}

/** Calm tracks for rest: calm:true, else the 3 lowest-energy tracks. */
export function restTracks(tracks: Track[]): Track[] {
  const calm = tracks.filter((t) => t.calm);
  if (calm.length) return calm;
  return [...tracks].sort((a, b) => a.energy - b.energy).slice(0, 3);
}

/** Round-robin picker that avoids repeating `avoidId` when it can. */
export function pickNext(pool: Track[], cursor: number, avoidId?: number): { track: Track | null; cursor: number } {
  if (!pool.length) return { track: null, cursor };
  let i = cursor % pool.length;
  if (pool.length > 1 && pool[i].id === avoidId) i = (i + 1) % pool.length;
  return { track: pool[i], cursor: i + 1 };
}

/** Where to start a track: sets start on the hook, rest from the top. Kept inside the file. */
export function startOffset(t: Track, mode: 'set' | 'rest'): number {
  if (mode === 'rest') return 0;
  const h = Number.isFinite(t.hookStart) ? t.hookStart : 0;
  return Math.max(0, Math.min(h, (t.duration || 30) - 8));
}
