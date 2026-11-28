// Guarded bridges to lane B's playlist API (importDeezerPlaylist, searchDeezer, recordLike, recordSkip).
// Coded against the names in the lane D brief; every call checks the function exists so the app compiles
// and runs whatever lane B ships. A local taste store keeps the like/skip loop visible either way.
import * as playlist from '../playlist';
import type { Track } from '../engine/types';

export interface ImportProgress {
  done: number;
  total: number;
  label?: string;
  /** Playlist title once known. */
  title?: string;
}
export interface ImportResult {
  name: string;
  tracks: Track[];
  /** Tracks of the playlist we could not analyse (no preview, no beat found). */
  skipped: number;
}

type Fn = (...a: unknown[]) => unknown;
const api = playlist as unknown as Record<string, Fn | undefined>;
const has = (name: string) => typeof api[name] === 'function';

export const deezerImportAvailable = () => has('importDeezerPlaylist');
export const deezerSearchAvailable = () => has('searchDeezer');

/** Accepts a deezer.com playlist/album/artist/track link (any locale), a link.deezer.com / deezer.page.link
 * short link, or a bare playlist id. Returns the string to hand to importDeezerPlaylist, or null. */
export function parsePlaylistRef(input: string): string | null {
  const s = input.trim();
  if (!s) return null;
  const parse = api.parseDeezerRef;
  if (parse) {
    const r = parse(s) as { kind: string; id?: number } | null;
    if (!r) return null;
    return r.kind === 'playlist' && r.id ? String(r.id) : s;
  }
  if (/^\d{3,}$/.test(s)) return s;
  const m = s.match(/deezer\.com\/(?:[a-z]{2}(?:-[a-z]{2})?\/)?playlist\/(\d+)/i);
  if (m) return m[1];
  if (/^https?:\/\/(deezer\.page\.link|link\.deezer\.com)\//i.test(s)) return s;
  return null;
}

function toProgress(a: unknown, b: unknown): ImportProgress {
  if (typeof a === 'number') return { done: a, total: typeof b === 'number' ? b : 0 };
  const o = (a ?? {}) as Record<string, unknown>;
  const done = Number(o.done ?? o.analysed ?? o.current ?? o.i ?? 0);
  const total = Number(o.total ?? o.count ?? o.n ?? 0);
  const STATUS: Record<string, string> = {
    resolving: 'Lecture du lien',
    fetching: 'Lecture de la playlist',
    analysing: 'Analyse du rythme',
  };
  const st = typeof o.status === 'string' ? STATUS[o.status] : undefined;
  const label = typeof o.label === 'string' ? o.label : typeof o.stage === 'string' ? o.stage : st;
  return { done, total, label, title: typeof o.title === 'string' ? o.title : undefined };
}

function isTrack(x: unknown): x is Track {
  return !!x && typeof x === 'object' && typeof (x as Track).id === 'number' && typeof (x as Track).title === 'string';
}

export async function importDeezer(ref: string, onProgress: (p: ImportProgress) => void): Promise<ImportResult> {
  const fn = api.importDeezerPlaylist;
  if (!fn) throw new Error("L'import Deezer n'est pas encore branché dans cette version.");
  // lane B: importDeezerPlaylist(ref, { limit, onProgress(p: ImportProgress) }) → { title, tracks, failed, noPreview }
  const r = (await fn(ref, {
    limit: 30,
    onProgress: (p: unknown) => onProgress(toProgress(p, undefined)),
  })) as unknown;
  if (Array.isArray(r)) return { name: 'Playlist Deezer', tracks: r.filter(isTrack), skipped: 0 };
  const o = (r ?? {}) as Record<string, unknown>;
  const tracks = Array.isArray(o.tracks) ? o.tracks.filter(isTrack) : [];
  const name = String(o.name ?? o.title ?? 'Playlist Deezer');
  const failed = Array.isArray(o.failed) ? o.failed.length : Number(o.failed ?? 0);
  const skipped = Number(o.skipped ?? failed + Number(o.noPreview ?? 0)) || 0;
  return { name, tracks, skipped };
}

export async function searchTracks(q: string): Promise<Track[]> {
  const fn = api.searchDeezer;
  if (!fn || !q.trim()) return [];
  // analyse: true → engine-ready tracks (beats found in the browser); without it beats are [] (not playable)
  const r = (await fn(q.trim(), { limit: 8, analyse: true })) as unknown;
  const list = Array.isArray(r) ? r : Array.isArray((r as { tracks?: unknown })?.tracks) ? (r as { tracks: unknown[] }).tracks : [];
  return list.filter(isTrack);
}

// ---- taste (likes / skips)
// Not 'foulee.taste.v1': that key belongs to playlist/taste.ts (lane B's artist-score store).
const KEY = 'foulee.votes.v1';
export interface Taste {
  likes: Record<number, { title: string; artist: string }>;
  skips: Record<number, { title: string; artist: string }>;
}
const empty = (): Taste => ({ likes: {}, skips: {} });

export function loadTaste(): Taste {
  try {
    const raw = localStorage.getItem(KEY);
    const t = raw ? (JSON.parse(raw) as Taste) : empty();
    return { likes: t.likes ?? {}, skips: t.skips ?? {} };
  } catch {
    return empty();
  }
}
function saveTaste(t: Taste) {
  try {
    localStorage.setItem(KEY, JSON.stringify(t));
  } catch {
    /* private mode */
  }
}

/** Pure: next taste after a vote (like removes a skip and vice versa; same vote again = undo). */
export function voteTaste(t: Taste, track: Pick<Track, 'id' | 'title' | 'artist'>, vote: 'like' | 'skip'): Taste {
  const likes = { ...t.likes };
  const skips = { ...t.skips };
  const info = { title: track.title, artist: track.artist };
  const mine = vote === 'like' ? likes : skips;
  const other = vote === 'like' ? skips : likes;
  if (mine[track.id]) delete mine[track.id];
  else {
    mine[track.id] = info;
    delete other[track.id];
  }
  return { likes, skips };
}

export function tasteOf(t: Taste, id: number): 'like' | 'skip' | null {
  return t.likes[id] ? 'like' : t.skips[id] ? 'skip' : null;
}

/** Records a vote locally and forwards it to lane B (recordLike / recordSkip) so the next playlist adapts. */
export function vote(track: Track, v: 'like' | 'skip'): Taste {
  const before = loadTaste();
  const next = voteTaste(before, track, v);
  saveTaste(next);
  const fn = v === 'like' ? api.recordLike : api.recordSkip;
  const added = tasteOf(next, track.id) === (v === 'like' ? 'like' : 'skip');
  if (fn && added) {
    try {
      void Promise.resolve(fn(track)).catch(() => {});
    } catch {
      /* lane B store failure: local taste still kept */
    }
  }
  return next;
}

/** Top artists among likes, for the "adaptative" explanation. */
export function likedArtists(t: Taste, n = 2): string[] {
  const c = new Map<string, number>();
  for (const x of Object.values(t.likes)) c.set(x.artist, (c.get(x.artist) ?? 0) + 1);
  return [...c.entries()].sort((a, b) => b[1] - a[1]).slice(0, n).map(([a]) => a);
}

/** French "de" with elision: deList(['Eminem','Drake']) -> "d'Eminem et de Drake". */
export function deList(names: string[], sep = ' et '): string {
  return names.map((n) => (/^[aeiouyéèêàâîïôûh]/i.test(n) ? `d’${n}` : `de ${n}`)).join(sep);
}
