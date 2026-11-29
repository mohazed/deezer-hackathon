// Typed client for the dev-server Deezer proxy (web/server/deezer.ts) + mapping to Foulée tracks (lane B).
import type { BeatAnalysis } from './beats';
import type { DeezerArtist, DeezerPlaylist, DeezerTrack, FouleeTrack } from './types';

const BASE = (import.meta.env?.BASE_URL as string | undefined) ?? '/';

export class DeezerError extends Error {
  status: number;
  constructor(message: string, status: number) {
    super(message);
    this.status = status;
  }
}

type FetchLike = (input: string, init?: RequestInit) => Promise<Response>;
let fetchImpl: FetchLike = (i, init) => fetch(i, init);

/** Test hook: swap the fetch used by the client (pass null to restore). */
export function setDeezerFetch(f: FetchLike | null): void {
  fetchImpl = f ?? ((i, init) => fetch(i, init));
}

export function apiUrl(path: string): string {
  return BASE.replace(/\/$/, '') + '/api/deezer' + path;
}

async function get<T>(path: string, signal?: AbortSignal): Promise<T> {
  let r: Response;
  try {
    r = await fetchImpl(apiUrl(path), { signal });
  } catch (e) {
    if ((e as Error).name === 'AbortError') throw e;
    throw new DeezerError('Deezer injoignable (serveur de dev lancé ?)', 0);
  }
  if (!r.ok) {
    let msg = `Deezer ${r.status}`;
    try {
      const j = (await r.json()) as { error?: string };
      if (j?.error) msg = j.error;
    } catch {
      /* not json */
    }
    throw new DeezerError(msg, r.status);
  }
  return (await r.json()) as T;
}

export const deezerApi = {
  search: (q: string, limit = 25, signal?: AbortSignal) =>
    get<{ data: DeezerTrack[] }>(`/search?q=${encodeURIComponent(q)}&limit=${limit}`, signal).then((j) => j.data ?? []),
  track: (id: number, signal?: AbortSignal) => get<DeezerTrack>(`/track/${id}`, signal),
  playlist: (id: number, limit = 100, signal?: AbortSignal) => get<DeezerPlaylist>(`/playlist/${id}?limit=${limit}`, signal),
  album: (id: number, signal?: AbortSignal) =>
    get<{ id: number; title: string; cover: string; tracks: DeezerTrack[] }>(`/album/${id}`, signal),
  artistTop: (id: number, limit = 10, signal?: AbortSignal) =>
    get<{ data: DeezerTrack[] }>(`/artist/${id}/top?limit=${limit}`, signal).then((j) => j.data ?? []),
  artistRelated: (id: number, limit = 10, signal?: AbortSignal) =>
    get<{ data: DeezerArtist[] }>(`/artist/${id}/related?limit=${limit}`, signal).then((j) => j.data ?? []),
  chart: (limit = 25, signal?: AbortSignal) => get<{ data: DeezerTrack[] }>(`/chart?limit=${limit}`, signal).then((j) => j.data ?? []),
  resolve: (url: string, signal?: AbortSignal) => get<{ url: string }>(`/resolve?url=${encodeURIComponent(url)}`, signal).then((j) => j.url),
};

/** Same-origin URL of the preview bytes (proxied, CORS-safe, Range-capable). Relative to BASE like catalog files. */
export function previewFile(id: number): string {
  return `api/deezer/preview/${id}`;
}

/** Absolute-path URL of the preview for fetch(). */
export function previewUrl(id: number): string {
  return apiUrl(`/preview/${id}`);
}

export type DeezerRef = { kind: 'playlist' | 'album' | 'artist' | 'track'; id: number } | { kind: 'shortlink'; url: string };

/**
 * Parses what a user pastes: a bare id (playlist), "playlist/123", a deezer.com URL in any locale
 * (https://www.deezer.com/fr/playlist/123?utm…), or a short link (link.deezer.com/s/…, deezer.page.link/…).
 */
export function parseDeezerRef(input: string): DeezerRef | null {
  const s = input.trim();
  if (!s) return null;
  if (/^\d{3,}$/.test(s)) return { kind: 'playlist', id: Number(s) };
  const m = /(?:^|\/)(playlist|album|artist|track)s?\/(\d+)/i.exec(s);
  if (m) return { kind: m[1].toLowerCase() as 'playlist', id: Number(m[2]) };
  if (/^(https?:\/\/)?(link\.deezer\.com|deezer\.page\.link)\//i.test(s)) {
    return { kind: 'shortlink', url: /^https?:/i.test(s) ? s : `https://${s}` };
  }
  return null;
}

function eraOf(date?: string): string | undefined {
  const y = Number((date ?? '').slice(0, 4));
  if (!y) return undefined;
  if (y < 2000) return '90s';
  if (y < 2010) return '2000s';
  if (y < 2020) return '2010s';
  return '2020s';
}

/**
 * Deezer track → Foulée track **without beats** (beats: [] until analysed). Do not hand such a track to the
 * engine: use analyseDeezerTrack() / withAnalysis() first.
 */
export function deezerToTrack(d: DeezerTrack, origin?: string): FouleeTrack {
  return {
    id: d.id,
    title: d.title_short || d.title,
    artist: d.artist?.name ?? '',
    cover: d.album?.cover_medium ?? d.album?.cover ?? '',
    file: previewFile(d.id),
    duration: 30,
    bpm: d.bpm && d.bpm > 0 ? d.bpm : 0,
    beats: [],
    downbeats: [],
    hookStart: 0,
    energy: 0.5,
    calm: false,
    source: 'deezer',
    artistId: d.artist?.id,
    albumId: d.album?.id,
    rank: d.rank,
    era: eraOf(d.release_date ?? d.album?.release_date),
    origin,
  };
}

/** Merge a browser analysis into a track (stepsPerBeat, beats, downbeats, hook, energy, calm). */
export function withAnalysis(t: FouleeTrack, a: BeatAnalysis): FouleeTrack {
  return {
    ...t,
    duration: a.duration,
    bpm: a.bpm,
    stepsPerBeat: a.stepsPerBeat,
    beats: a.beats,
    downbeats: a.downbeats,
    hookStart: a.hookStart,
    energy: a.energy,
    calm: a.calm,
    analysed: 'browser',
    beatConfidence: a.confidence,
  };
}

/** True when the track has a beat grid the engine can use. */
export function isPlayable(t: Pick<FouleeTrack, 'beats' | 'downbeats' | 'bpm'>): boolean {
  return t.bpm > 0 && t.beats.length >= 16 && t.downbeats.length >= 4;
}

/** Usable for running: a preview exists and the track is readable. */
export function hasPreview(d: DeezerTrack): boolean {
  return d.readable !== false && (d.preview === undefined || Boolean(d.preview));
}
