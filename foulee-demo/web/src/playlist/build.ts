// Session playlist from music prefs (pure, unit-tested in playlist.test.ts).
// Tracks are ranked by tag match, then the run engine's cadence coverage is guaranteed.
import type { Track } from '../engine/types';
import type { MusicPrefs } from '../session/types';
import { isEmptyPrefs } from './parse';

/** At least this many tracks (contract: ≥ 8). */
export const MIN_TRACKS = 12;
/** Matched tracks kept before coverage fill (each decoded track costs ~10 MB of RAM). */
export const MAX_MATCHED = 30;
/** Hard cap on the whole playlist. */
export const MAX_TRACKS = 36;

/** Cadence bins (steps/min) the run engine needs at least one track in (walk → sprint). */
export const CADENCE_BINS: [number, number][] = [
  [120, 140],
  [140, 155],
  [155, 165],
  [165, 172],
  [172, 180],
  [180, 190],
  [190, 201],
];

export function cadenceOf(t: Pick<Track, 'bpm' | 'stepsPerBeat'>): number {
  return t.bpm * (t.stepsPerBeat === 1 ? 1 : 2);
}

/** Tag score of a track for the prefs (0 = no match). Empty prefs → rap US (the product default). */
export function scoreTrack(t: Track, prefs: MusicPrefs): number {
  const p = isEmptyPrefs(prefs) ? { ...prefs, genres: ['rap-us'] } : prefs;
  let s = 0;
  if (t.genre && p.genres.includes(t.genre)) s += 3;
  if (t.era && p.eras.includes(t.era)) s += 2;
  const moods = t.moods ?? [];
  const hits = p.moods.filter((m) => moods.includes(m)).length;
  s += Math.min(2, hits) * 1.5;
  if (p.moods.includes('detente') && t.calm) s += 1;
  // a genre asked but not matched weighs down era/mood-only matches
  if (p.genres.length && !(t.genre && p.genres.includes(t.genre))) s *= 0.5;
  // hand-picked tracks always make it into a matching playlist, classics are favoured
  if (s > 0 && t.priority) s += t.priority === 2 ? 6 : 1;
  return s;
}

/** Synchronous core of buildPlaylist. */
export function buildPlaylistSync(prefs: MusicPrefs, catalog: Track[], rand?: () => number): Track[] {
  if (!catalog.length) return [];
  // rand: shuffle among good matches so two sessions with the same prefs don't get the same playlist
  const scored = catalog.map((t, i) => {
    const s = scoreTrack(t, prefs);
    return { t, s: rand && s > 0 ? s * (0.7 + 0.6 * rand()) : s, i };
  });
  const byScore = [...scored].sort((a, b) => b.s - a.s || a.i - b.i);
  const chosen: typeof scored = byScore.filter((x) => x.s > 0).slice(0, MAX_MATCHED);
  const has = (x: (typeof scored)[number]) => chosen.includes(x);

  // cadence coverage: best-scoring track in each empty bin
  for (const [lo, hi] of CADENCE_BINS) {
    if (chosen.length >= MAX_TRACKS) break;
    const inBin = (x: (typeof scored)[number]) => cadenceOf(x.t) >= lo && cadenceOf(x.t) < hi;
    if (chosen.some(inBin)) continue;
    const add = byScore.find((x) => inBin(x) && !has(x));
    if (add) chosen.push(add);
  }
  // récup needs a calm track
  if (!chosen.some((x) => x.t.calm)) {
    const calm = byScore.find((x) => x.t.calm && !has(x));
    if (calm && chosen.length < MAX_TRACKS) chosen.push(calm);
  }
  // fill to the minimum
  for (const x of byScore) {
    if (chosen.length >= Math.min(MIN_TRACKS, catalog.length)) break;
    if (!has(x)) chosen.push(x);
  }
  // matches first (score), then fills; stable
  return chosen.sort((a, b) => b.s - a.s || a.i - b.i).map((x) => x.t);
}

/** Session playlist (≥ 8 tracks, never empty while the catalog is not). */
export async function buildPlaylist(prefs: MusicPrefs, catalog: Track[]): Promise<Track[]> {
  const out = buildPlaylistSync(prefs, catalog, Math.random);
  return out.length ? out : catalog.slice();
}
