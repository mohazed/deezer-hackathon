// "Enregistrer" (summary): the tracks of a session saved as the user's own playlist, Deezer "Mes playlists"
// style, in localStorage. Pure helpers take the storage as a parameter (tested in saved.test.ts).
import type { Track } from '../engine/types';
import { artistLine, coverOf, type Mix } from './mixes';

export interface SavedMix {
  id: string;
  title: string;
  /** ms since epoch */
  created: number;
  trackIds: number[];
}

type KV = Pick<Storage, 'getItem' | 'setItem'>;
export const SAVED_KEY = 'cadence.savedMixes';
const COLORS = ['#A238FF', '#2F6BDF', '#0E9F74', '#E8418C', '#F2752B'];

function store(): KV | null {
  try {
    return typeof localStorage !== 'undefined' ? localStorage : null;
  } catch {
    return null;
  }
}

export function loadSavedMixes(kv: KV | null = store()): SavedMix[] {
  try {
    const v = JSON.parse(kv?.getItem(SAVED_KEY) ?? '[]') as SavedMix[];
    return Array.isArray(v) ? v.filter((x) => x && typeof x.id === 'string' && Array.isArray(x.trackIds)) : [];
  } catch {
    return [];
  }
}

/** Saves (newest first). Saving the same tracks again under the same title keeps one copy. */
export function saveMix(title: string, tracks: Track[], kv: KV | null = store(), now = Date.now()): SavedMix[] {
  const ids = tracks.map((t) => t.id);
  const list = loadSavedMixes(kv).filter((x) => !(x.title === title && x.trackIds.join() === ids.join()));
  const next = [{ id: `saved-${now}`, title, created: now, trackIds: ids }, ...list].slice(0, 30);
  try {
    kv?.setItem(SAVED_KEY, JSON.stringify(next));
  } catch {
    /* blocked */
  }
  return next;
}

export function deleteSavedMix(id: string, kv: KV | null = store()): SavedMix[] {
  const next = loadSavedMixes(kv).filter((x) => x.id !== id);
  try {
    kv?.setItem(SAVED_KEY, JSON.stringify(next));
  } catch {
    /* blocked */
  }
  return next;
}

/** A saved playlist as a Mix the playlist page can show (tracks resolved in `pool`, unknown ids dropped). */
export function savedToMix(s: SavedMix, pool: Track[], index = 0): Mix | null {
  const byId = new Map(pool.map((t) => [t.id, t]));
  const tracks = s.trackIds.map((id) => byId.get(id)).filter((t): t is Track => !!t);
  if (!tracks.length) return null;
  return {
    id: s.id,
    kind: 'saved',
    title: s.title,
    tagline: s.title,
    description: 'Ta playlist, enregistrée après une séance Cadence.',
    artists: artistLine(tracks),
    color: COLORS[index % COLORS.length],
    cover: coverOf(tracks),
    tracks,
    prefs: { genres: [], eras: [], moods: [] },
  };
}
