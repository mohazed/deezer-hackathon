// Home playlists (pure, unit-tested in mixes.test.ts): "Fait pour toi" Dailies and Flow-by-genre mixes,
// generated from the catalog with deterministic picks (same day + same tile = same playlist).
import type { Track } from '../engine/types';
import type { MusicPrefs } from '../session/types';
import { CADENCE_BINS, cadenceOf, scoreTrack } from './build';
import { playedTester, trackKey } from '../engine/selection';

export interface Mix {
  id: string;
  kind: 'daily' | 'flow' | 'saved';
  /** "Daily 1" / "Flow Rap FR" */
  title: string;
  /** identity, e.g. "Rap FR énergie" */
  tagline: string;
  description: string;
  /** Deezer-style line: "Ninho, Tiakola, SDM et plus" */
  artists: string;
  color: string;
  cover?: string;
  tracks: Track[];
  /** music prefs the mix stands for (entry screen, playlist name, cadence fallback) */
  prefs: MusicPrefs;
}

/** Day key (local date) the Dailies are seeded with. */
export function dayKey(d = new Date()): string {
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
}

function hashStr(s: string): number {
  let h = 2166136261;
  for (let i = 0; i < s.length; i++) h = Math.imul(h ^ s.charCodeAt(i), 16777619);
  return h >>> 0;
}

/** mulberry32: small seeded PRNG. */
export function seeded(seed: string): () => number {
  let a = hashStr(seed);
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

const has = (t: Track, m: string) => (t.moods ?? []).includes(m);

interface DailySpec {
  tagline: string;
  description: string;
  color: string;
  prefs: MusicPrefs;
  /** 0 = not in this mix */
  score: (t: Track) => number;
}

/** The five Dailies: each has its own identity; the picks change every day. */
export const DAILY_SPECS: DailySpec[] = [
  {
    tagline: 'Rap FR énergie',
    description: 'Du rap français qui cogne, pour garder le rythme quand ça pique.',
    color: '#2F6BDF',
    prefs: { genres: ['rap-fr'], eras: [], moods: ['energie'] },
    score: (t) => (t.genre === 'rap-fr' ? 2 + t.energy + (has(t, 'energie') || has(t, 'motivation') ? 0.5 : 0) : 0),
  },
  {
    tagline: 'Années 2000',
    description: 'Les tubes des années 2000, pop, R&B et rap : la nostalgie qui fait avancer.',
    color: '#D9A300',
    prefs: { genres: [], eras: ['2000s'], moods: [] },
    score: (t) => (t.era === '2000s' ? 2 + 0.5 * t.energy : 0),
  },
  {
    tagline: 'Chill & récup',
    description: 'Des titres plus posés pour les footings tranquilles, les récups et le retour au calme.',
    color: '#0E9F74',
    prefs: { genres: [], eras: [], moods: ['detente'] },
    score: (t) => {
      const calmish = t.calm || has(t, 'detente') || t.energy < 0.45;
      return calmish ? 2 + (1 - t.energy) + (t.calm ? 0.5 : 0) : 0;
    },
  },
  {
    tagline: 'R&B & Pop fun',
    description: 'R&B et pop qui donnent le sourire : un mélange léger et dansant.',
    color: '#E8418C',
    prefs: { genres: ['rnb', 'pop'], eras: [], moods: ['fun'] },
    score: (t) => (t.genre === 'rnb' || t.genre === 'pop' ? 1 + (has(t, 'fun') ? 1.5 : 0) + 0.3 * t.energy : 0),
  },
  {
    tagline: 'Électro sprint',
    description: 'Électro rapide et intense, taillé pour les fractionnés et les fins de séance.',
    color: '#8C52FF',
    prefs: { genres: ['electro'], eras: [], moods: ['energie'] },
    score: (t) => (t.genre === 'electro' ? 2 + t.energy + (cadenceOf(t) >= 165 ? 0.5 : 0) : 0),
  },
];

/** Pick n tracks by score with seeded jitter; at most 2 per artist so the mix feels varied. */
export function pickTracks(catalog: Track[], score: (t: Track) => number, n: number, rand: () => number): Track[] {
  const ranked = catalog
    .map((t, i) => { const s = score(t); return { t, i, s: s > 0 && t.priority ? s + (t.priority === 2 ? 6 : 1) : s }; })
    .filter((x) => x.s > 0)
    .map((x) => ({ ...x, k: x.s * (0.6 + 0.8 * rand()) }))
    .sort((a, b) => b.k - a.k || a.i - b.i);
  const perArtist = new Map<string, number>();
  const out: Track[] = [];
  for (const pass of [2, Infinity]) {
    for (const x of ranked) {
      if (out.length >= n) break;
      if (out.includes(x.t)) continue;
      const c = perArtist.get(x.t.artist) ?? 0;
      if (c >= pass) continue;
      perArtist.set(x.t.artist, c + 1);
      out.push(x.t);
    }
  }
  return out;
}

/** "A, B, C et plus" (distinct artists, in playlist order). */
export function artistLine(tracks: Track[], max = 3): string {
  const names: string[] = [];
  for (const t of tracks) {
    const a = t.artist.split(/,| feat\.| ft\.| & /i)[0].trim();
    if (a && !names.includes(a)) names.push(a);
    if (names.length >= max) break;
  }
  if (!names.length) return '';
  return names.length < max ? names.join(', ') : `${names.join(', ')} et plus`;
}

export function coverOf(tracks: Track[]): string | undefined {
  return tracks.find((t) => t.cover)?.cover;
}

/** The five "Fait pour toi" Dailies of the day (20–25 tracks each). */
export function dailyMixes(catalog: Track[], day = dayKey()): Mix[] {
  return DAILY_SPECS.map((spec, i) => {
    const rand = seeded(`daily:${day}:${i}`);
    const n = 20 + Math.floor(rand() * 6);
    const tracks = pickTracks(catalog, spec.score, n, rand);
    return {
      id: `daily-${i + 1}`,
      kind: 'daily',
      title: `Daily ${i + 1}`,
      tagline: spec.tagline,
      description: spec.description,
      artists: artistLine(tracks),
      color: spec.color,
      cover: coverOf(tracks),
      tracks,
      prefs: spec.prefs,
    };
  });
}

/** A Flow-by-genre mix (25 tracks), seeded by the day so it changes daily. */
export function flowMix(
  catalog: Track[],
  tile: { label: string; color: string; prefs: Pick<MusicPrefs, 'genres' | 'eras'>; description?: string },
  day = dayKey(),
): Mix {
  const prefs: MusicPrefs = { ...tile.prefs, moods: [] };
  const rand = seeded(`flow:${day}:${tile.label}`);
  // tag match first, energy breaks ties (a running Flow)
  const tracks = pickTracks(catalog, (t) => { const s = scoreTrack(t, prefs); return s > 0 ? s + 0.5 * t.energy : 0; }, 25, rand);
  return {
    id: `flow-${tile.label}`,
    kind: 'flow',
    title: `Flow ${tile.label}`,
    tagline: tile.label,
    description: tile.description ?? `Ton Flow ${tile.label} du jour : il se cale sur ta foulée et apprend de tes J'aime.`,
    artists: artistLine(tracks),
    color: tile.color,
    cover: coverOf(tracks),
    tracks,
    prefs,
  };
}

/** Display name: "Daily 1 · Rap FR énergie", "Flow Rock". */
export function mixName(m: Pick<Mix, 'kind' | 'title' | 'tagline'>): string {
  return m.kind === 'daily' ? `${m.title} · ${m.tagline}` : m.title;
}

/** Estimated play time of a mix (s): each preview plays once, as it is (the engine never loops previews). */
export function mixDuration(tracks: Track[]): number {
  return tracks.reduce((s, t) => s + (t.duration || 30), 0);
}

/** "1 h 12 min" / "48 min" */
export function fmtMixDuration(sec: number): string {
  const m = Math.round(sec / 60);
  return m >= 60 ? `${Math.floor(m / 60)} h ${String(m % 60).padStart(2, '0')} min` : `${m} min`;
}

/** Pace hint for a track: the running cadence it fits. */
export function paceHint(t: Track): string {
  const c = cadenceOf(t);
  if (c < 145) return 'Échauffement';
  if (c < 160) return 'Footing';
  if (c < 172) return 'Endurance';
  if (c < 182) return 'Tempo';
  return 'Sprint';
}

/**
 * Session pool for a mix: exactly the mix's tracks, plus, only where the run engine would have no track for
 * a cadence (or no calm track for a recovery), the closest catalog track of the same genre (else any genre).
 */
export function mixPool(mix: Track[], catalog: Track[]): Track[] {
  const out = [...mix];
  const ids = new Set(mix.map((t) => t.id));
  const genres = new Set(mix.map((t) => t.genre).filter(Boolean));
  const rest = catalog.filter((t) => !ids.has(t.id));
  const take = (ok: (t: Track) => boolean) => {
    const pick = rest.find((t) => ok(t) && genres.has(t.genre) && !ids.has(t.id)) ?? rest.find((t) => ok(t) && !ids.has(t.id));
    if (pick) {
      out.push(pick);
      ids.add(pick.id);
    }
  };
  for (const [lo, hi] of CADENCE_BINS) {
    const inBin = (t: Track) => cadenceOf(t) >= lo && cadenceOf(t) < hi;
    if (!out.some(inBin)) take(inBin);
  }
  if (!out.some((t) => t.calm)) take((t) => !!t.calm);
  return out;
}

/**
 * Session pool top-up (strict no-repeat): previews play once (≈ 30 s), so a 12–36 track playlist runs out
 * in a long run. When fewer than `min` distinct unplayed songs are left in the pool, returns up to `batch`
 * catalog tracks that are not in the pool (by id nor by title + artist): same genres as the pool first,
 * then near the runner's cadence (±8 %), shuffled inside each group. [] while the pool still has enough.
 */
export function topUpPool(
  catalog: Track[],
  pool: Track[],
  played: number[],
  o: { cadence?: number | null; min?: number; batch?: number; rand?: () => number } = {},
): Track[] {
  const min = o.min ?? 6;
  const batch = o.batch ?? 8;
  const rand = o.rand ?? Math.random;
  const isPlayed = playedTester(pool, played);
  const unplayed = new Set(pool.filter((t) => !isPlayed(t)).map(trackKey));
  if (unplayed.size >= min) return [];
  const ids = new Set(pool.map((t) => t.id));
  const keys = new Set(pool.map(trackKey));
  const genres = new Set(pool.map((t) => t.genre).filter(Boolean));
  const near = (t: Track) => o.cadence == null || Math.abs(cadenceOf(t) - o.cadence) / o.cadence <= 0.08;
  const group = (t: Track) => (genres.has(t.genre) ? 0 : 2) + (near(t) ? 0 : 1);
  const rest = catalog
    .filter((t) => !ids.has(t.id) && !keys.has(trackKey(t)) && !isPlayed(t))
    .map((t) => ({ t, g: group(t), r: rand() }))
    .sort((a, b) => a.g - b.g || a.r - b.r);
  const out: Track[] = [];
  for (const { t } of rest) {
    if (out.length >= batch) break;
    const k = trackKey(t);
    if (keys.has(k)) continue;
    keys.add(k);
    out.push(t);
  }
  return out;
}
