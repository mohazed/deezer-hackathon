// Listener taste from likes / skips (lane B). Persisted in localStorage, React-free subscribe API.
// A like boosts the artist (and remembers the track), a skip demotes the artist and the track.

export interface TasteArtist {
  name: string;
  id?: number;
  /** > 0 liked, < 0 skipped; clamped to [-3, 5]. */
  score: number;
}

export interface Taste {
  v: 1;
  artists: Record<string, TasteArtist>; // key: normalised artist name
  liked: number[]; // track ids, newest last
  skipped: number[]; // track ids, newest last
  genres: Record<string, number>;
  updatedAt: number;
}

export interface TasteTrackRef {
  id: number;
  artist: string;
  artistId?: number;
  genre?: string;
}

const KEY = 'foulee.taste.v1';
const MAX_IDS = 200;
export const LIKE_BOOST = 1;
export const SKIP_PENALTY = 0.6;

export function emptyTaste(): Taste {
  return { v: 1, artists: {}, liked: [], skipped: [], genres: {}, updatedAt: 0 };
}

export function artistKey(name: string): string {
  return name
    .toLowerCase()
    .normalize('NFD')
    .replace(/[̀-ͯ]/g, '')
    .replace(/[^a-z0-9]+/g, '');
}

let current: Taste | null = null;
const listeners = new Set<(t: Taste) => void>();

function load(): Taste {
  try {
    const raw = globalThis.localStorage?.getItem(KEY);
    if (raw) {
      const t = JSON.parse(raw) as Taste;
      if (t && t.v === 1 && t.artists) return { ...emptyTaste(), ...t };
    }
  } catch {
    /* blocked storage */
  }
  return emptyTaste();
}

function save(t: Taste): void {
  try {
    globalThis.localStorage?.setItem(KEY, JSON.stringify(t));
  } catch {
    /* memory only */
  }
}

export function getTaste(): Taste {
  if (!current) current = load();
  return current;
}

export function subscribeTaste(fn: (t: Taste) => void): () => void {
  listeners.add(fn);
  return () => listeners.delete(fn);
}

function commit(t: Taste): Taste {
  current = { ...t, updatedAt: Date.now() };
  save(current);
  for (const fn of listeners) fn(current);
  return current;
}

const clamp = (v: number) => Math.max(-3, Math.min(5, v));
const pushId = (ids: number[], id: number) => [...ids.filter((x) => x !== id), id].slice(-MAX_IDS);

/** Pure: taste after a like. */
export function applyLike(t: Taste, track: TasteTrackRef): Taste {
  const k = artistKey(track.artist);
  const prev = t.artists[k] ?? { name: track.artist, score: 0 };
  return {
    ...t,
    artists: { ...t.artists, [k]: { name: track.artist, id: track.artistId ?? prev.id, score: clamp(prev.score + LIKE_BOOST) } },
    liked: pushId(t.liked, track.id),
    skipped: t.skipped.filter((x) => x !== track.id),
    genres: track.genre ? { ...t.genres, [track.genre]: (t.genres[track.genre] ?? 0) + 1 } : t.genres,
  };
}

/** Pure: taste after a skip. */
export function applySkip(t: Taste, track: TasteTrackRef): Taste {
  const k = artistKey(track.artist);
  const prev = t.artists[k] ?? { name: track.artist, score: 0 };
  return {
    ...t,
    artists: { ...t.artists, [k]: { name: track.artist, id: track.artistId ?? prev.id, score: clamp(prev.score - SKIP_PENALTY) } },
    skipped: pushId(t.skipped, track.id),
    liked: t.liked.filter((x) => x !== track.id),
    genres: track.genre ? { ...t.genres, [track.genre]: (t.genres[track.genre] ?? 0) - 0.5 } : t.genres,
  };
}

/** "J'aime" on a track: boosts its artist, persisted. Returns the new taste. */
export function recordLike(track: TasteTrackRef): Taste {
  return commit(applyLike(getTaste(), track));
}

/** "Passer" on a track: demotes the track and its artist, persisted. */
export function recordSkip(track: TasteTrackRef): Taste {
  return commit(applySkip(getTaste(), track));
}

export function isLiked(id: number): boolean {
  return getTaste().liked.includes(id);
}

export function resetTaste(): void {
  commit(emptyTaste());
}

/** Liked artists, best first (for the "Ton profil" panel and gap filling). */
export function topArtists(t: Taste = getTaste(), n = 5): TasteArtist[] {
  return Object.values(t.artists)
    .filter((a) => a.score > 0)
    .sort((a, b) => b.score - a.score)
    .slice(0, n);
}

export function artistScore(t: Taste, artist: string): number {
  return t.artists[artistKey(artist)]?.score ?? 0;
}
