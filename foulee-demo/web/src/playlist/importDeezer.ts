// Import a real Deezer playlist / album / artist into Foulée (lane B): fetch the tracks through the dev proxy,
// analyse each 30 s preview in the browser (concurrency 3, progress events), return engine-ready tracks.
// React-free: importDeezerPlaylist() (promise + onProgress) or startImport() (job with subscribe/cancel).
import { analyseDeezerTrack, runPool } from '../deezer/analyse';
import { deezerApi, deezerToTrack, hasPreview, isPlayable, parseDeezerRef, type DeezerRef } from '../deezer/client';
import type { DeezerTrack, FouleeTrack } from '../deezer/types';
import type { Engine, Track } from '../engine/types';
import type { MusicPrefs } from '../session/types';
import { buildPlaylistSync, cadenceOf, CADENCE_BINS, MAX_TRACKS, MIN_TRACKS } from './build';

export type ImportStatus = 'resolving' | 'fetching' | 'analysing' | 'done' | 'error' | 'cancelled';

export interface ImportFailure {
  id: number;
  title: string;
  artist: string;
  reason: string;
}

export interface ImportProgress {
  status: ImportStatus;
  /** Playlist / album / artist name once known. */
  title: string;
  cover: string;
  /** Tracks that will be analysed. */
  total: number;
  /** Analysed so far (ok + failed). */
  done: number;
  /** Playable tracks so far (also in `tracks`). */
  ok: number;
  failed: ImportFailure[];
  /** "Artist – Title" being analysed (last started). */
  current: string;
  tracks: FouleeTrack[];
  error?: string;
}

export interface ImportResult {
  title: string;
  cover: string;
  tracks: FouleeTrack[];
  failed: ImportFailure[];
  /** Tracks without a preview (not readable in this country, etc.). */
  noPreview: number;
}

export interface ImportApi {
  playlist(id: number, limit?: number): Promise<{ title: string; picture: string; tracks: DeezerTrack[] }>;
  album(id: number): Promise<{ title: string; cover: string; tracks: DeezerTrack[] }>;
  artistTop(id: number, limit?: number): Promise<DeezerTrack[]>;
  track(id: number): Promise<DeezerTrack>;
  resolve(url: string): Promise<string>;
}

export interface ImportOptions {
  /** Max tracks analysed (default 40). */
  limit?: number;
  concurrency?: number;
  onProgress?: (p: ImportProgress) => void;
  /** Called with each playable track as soon as it is analysed. */
  onTrack?: (t: FouleeTrack) => void;
  signal?: AbortSignal;
  /** When given, analysed tracks are pushed to the engine pool in batches (engine.addTracks). */
  engine?: Pick<Engine, 'addTracks' | 'setTracks'> | null;
  api?: ImportApi;
  analyse?: (t: FouleeTrack, signal?: AbortSignal) => Promise<{ track: FouleeTrack }>;
}

function initial(): ImportProgress {
  return { status: 'resolving', title: '', cover: '', total: 0, done: 0, ok: 0, failed: [], current: '', tracks: [] };
}

async function resolveRef(input: string | number, api: ImportApi): Promise<Exclude<DeezerRef, { kind: 'shortlink' }>> {
  let ref = typeof input === 'number' ? ({ kind: 'playlist', id: input } as DeezerRef) : parseDeezerRef(input);
  if (!ref) throw new Error('Lien Deezer non reconnu (colle un lien de playlist, d’album ou d’artiste)');
  if (ref.kind === 'shortlink') {
    const url = await api.resolve(ref.url);
    ref = parseDeezerRef(url);
    if (!ref || ref.kind === 'shortlink') throw new Error('Lien court Deezer non résolu');
  }
  return ref;
}

/** Fetch → analyse (background, concurrency 3) → engine-ready tracks. Rejects only on fetch errors. */
export async function importDeezerPlaylist(urlOrId: string | number, opts: ImportOptions = {}): Promise<ImportResult> {
  const api = opts.api ?? deezerApi;
  const analyse = opts.analyse ?? analyseDeezerTrack;
  const limit = opts.limit ?? 40;
  let p = initial();
  const emit = (patch: Partial<ImportProgress>) => {
    p = { ...p, ...patch };
    opts.onProgress?.(p);
  };
  emit({});
  try {
    const ref = await resolveRef(urlOrId, api);
    emit({ status: 'fetching' });
    let title = '';
    let cover = '';
    let list: DeezerTrack[] = [];
    if (ref.kind === 'playlist') {
      const pl = await api.playlist(ref.id, Math.min(400, limit * 2));
      title = pl.title;
      cover = pl.picture;
      list = pl.tracks;
    } else if (ref.kind === 'album') {
      const al = await api.album(ref.id);
      title = al.title;
      cover = al.cover;
      list = al.tracks;
    } else if (ref.kind === 'artist') {
      list = await api.artistTop(ref.id, Math.min(50, limit));
      title = list[0] ? `Top ${list[0].artist.name}` : 'Top artiste';
      cover = list[0]?.album?.cover_medium ?? '';
    } else {
      const t = await api.track(ref.id);
      list = [t];
      title = t.title;
      cover = t.album?.cover_medium ?? '';
    }
    const seen = new Set<number>();
    const usable = list.filter((d) => {
      if (!d || seen.has(d.id) || !hasPreview(d)) return false;
      seen.add(d.id);
      return true;
    });
    const noPreview = list.length - usable.length;
    const origin = ref.kind === 'playlist' ? `Playlist ${title}` : ref.kind === 'album' ? `Album ${title}` : title;
    const todo = usable.slice(0, limit).map((d) => deezerToTrack(d, origin));
    emit({ status: 'analysing', title, cover, total: todo.length });

    // push to the engine in small batches so the run can use them before the import ends
    let batch: FouleeTrack[] = [];
    let flushing: Promise<void> = Promise.resolve();
    const flush = () => {
      const b = batch;
      batch = [];
      if (b.length && opts.engine?.addTracks) flushing = flushing.then(() => opts.engine!.addTracks!(b as Track[])).catch(() => undefined);
    };
    const ok: FouleeTrack[] = [];
    const failed: ImportFailure[] = [];
    await runPool(
      todo,
      opts.concurrency ?? 3,
      async (t) => {
        emit({ current: `${t.artist} – ${t.title}` });
        try {
          const { track } = await analyse(t, opts.signal);
          if (!isPlayable(track) || (track.beatConfidence ?? 1) < 0.25) throw new Error('rythme pas assez net');
          ok.push(track);
          opts.onTrack?.(track);
          batch.push(track);
          if (batch.length >= 3) flush();
        } catch (e) {
          if ((e as Error).name === 'AbortError') throw e;
          failed.push({ id: t.id, title: t.title, artist: t.artist, reason: String((e as Error).message ?? e) });
        }
        emit({ done: ok.length + failed.length, ok: ok.length, failed: [...failed], tracks: [...ok] });
      },
      opts.signal,
    );
    flush();
    await flushing;
    // keep the playlist order
    const order = new Map(todo.map((t, i) => [t.id, i]));
    ok.sort((a, b) => (order.get(a.id) ?? 0) - (order.get(b.id) ?? 0));
    if (opts.signal?.aborted) {
      emit({ status: 'cancelled', tracks: ok });
    } else emit({ status: 'done', tracks: ok, current: '' });
    return { title, cover, tracks: ok, failed, noPreview };
  } catch (e) {
    const aborted = opts.signal?.aborted || (e as Error).name === 'AbortError';
    emit({ status: aborted ? 'cancelled' : 'error', error: aborted ? undefined : String((e as Error).message ?? e) });
    throw e;
  }
}

export interface ImportJob {
  getState(): ImportProgress;
  subscribe(fn: (p: ImportProgress) => void): () => void;
  cancel(): void;
  /** Resolves with the result (also on cancel, with what was analysed); rejects on fetch errors. */
  done: Promise<ImportResult>;
}

/** Same as importDeezerPlaylist, as a job object (for useSyncExternalStore or plain callbacks). */
export function startImport(urlOrId: string | number, opts: Omit<ImportOptions, 'signal' | 'onProgress'> = {}): ImportJob {
  const ctrl = new AbortController();
  const listeners = new Set<(p: ImportProgress) => void>();
  let state = initial();
  const done = importDeezerPlaylist(urlOrId, {
    ...opts,
    signal: ctrl.signal,
    onProgress: (p) => {
      state = p;
      for (const fn of listeners) fn(p);
    },
  }).catch((e) => {
    if (ctrl.signal.aborted) return { title: state.title, cover: state.cover, tracks: state.tracks, failed: state.failed, noPreview: 0 };
    throw e;
  });
  done.catch(() => undefined); // the caller may only subscribe
  return {
    getState: () => state,
    subscribe(fn) {
      listeners.add(fn);
      return () => listeners.delete(fn);
    },
    cancel: () => ctrl.abort(),
    done,
  };
}

/** Push tracks into an engine pool if it supports it (lane A API). Returns false when it does not. */
export async function pushToEngine(
  engine: Partial<Pick<Engine, 'addTracks' | 'setTracks'>> | null | undefined,
  tracks: Track[],
  mode: 'add' | 'replace' = 'add',
): Promise<boolean> {
  const playable = tracks.filter((t) => isPlayable(t));
  if (!engine || !playable.length) return false;
  if (mode === 'replace' && engine.setTracks) {
    await engine.setTracks(playable);
    return true;
  }
  if (engine.addTracks) {
    await engine.addTracks(playable);
    return true;
  }
  return false;
}

/**
 * Session playlist that starts from the user's imported Deezer tracks, then fills the cadence bins the run
 * engine needs (and one calm track for récup) from the catalog. ≥ 8 tracks, never empty while either input is not.
 */
export function buildPlaylistWithImports(prefs: MusicPrefs, catalog: Track[], imported: Track[]): Track[] {
  const own = imported.filter((t) => isPlayable(t)).slice(0, MAX_TRACKS - 4);
  if (!own.length) return buildPlaylistSync(prefs, catalog);
  const ranked = buildPlaylistSync(prefs, catalog);
  const rest = [...ranked, ...catalog.filter((t) => !ranked.includes(t))];
  const out = [...own];
  const has = (id: number) => out.some((t) => t.id === id);
  for (const [lo, hi] of CADENCE_BINS) {
    if (out.length >= MAX_TRACKS) break;
    const inBin = (t: Track) => cadenceOf(t) >= lo && cadenceOf(t) < hi;
    if (out.some(inBin)) continue;
    const add = rest.find((t) => inBin(t) && !has(t.id));
    if (add) out.push(add);
  }
  if (!out.some((t) => t.calm)) {
    const calm = rest.find((t) => t.calm && !has(t.id));
    if (calm) out.push(calm);
  }
  for (const t of rest) {
    if (out.length >= MIN_TRACKS) break;
    if (!has(t.id)) out.push(t);
  }
  return out;
}
