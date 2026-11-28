// Longer tracks from 30 s previews: an "extended mix" made by repeating a 4- or 8-bar phrase around the
// hook, cut exactly on downbeats so the loop is seamless and stays on the beat grid. No audio is copied:
// the run engine loops the AudioBufferSource (loopStart/loopEnd), the gym player jumps back one loop.
// Each track gets its own length (40 s to 1 min 30) so the session doesn't feel like a 30 s carousel.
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

/** Length the track should play for (s): varies per track, a bit longer for high-energy tracks. */
export function targetLength(t: Pick<Track, 'id' | 'energy'>): number {
  const steps = [40, 50, 60, 70, 80, 90];
  const h = Math.abs(Math.imul(t.id | 0, 2654435761)) >>> 0;
  const i = h % steps.length;
  const boost = (t.energy ?? 0.5) >= 0.75 && i < steps.length - 1 ? 1 : 0;
  return steps[i + boost];
}

/** Pick the phrase to loop: 8 bars (else 4) starting at the hook's downbeat, ending ≥ 1 bar before the end. */
export function chooseLoop(t: Pick<Track, 'downbeats' | 'hookStart' | 'duration'>, bufferDur: number, target: number): TrackLoop | null {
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
      const repeats = Math.max(0, Math.min(8, Math.round((target - dur) / len)));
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
export function extendTrack(track: Track, bufferDur: number, target = targetLength(track)): { track: Track; loop: TrackLoop | null } {
  const lp = chooseLoop(track, bufferDur, target);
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
