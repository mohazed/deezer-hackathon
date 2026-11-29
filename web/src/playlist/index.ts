// Lane 4 → all: catalog, music prefs, session playlist, run-goal math (CONTRACT.md Revision 3).
import type { Track } from '../engine/types';
import type { MusicPrefs } from '../session/types';
import { localParseMusicPrompt, sanitizePrefs } from './parse';
import { analyseDeezerTrack, runPool } from '../deezer/analyse';
import { deezerApi, deezerToTrack, hasPreview, isPlayable } from '../deezer/client';
import type { FouleeTrack } from '../deezer/types';

export { buildPlaylist, buildPlaylistSync, cadenceOf, scoreTrack, CADENCE_BINS, MIN_TRACKS } from './build';
export {
  dailyMixes,
  flowMix,
  mixPool,
  topUpPool,
  mixName,
  mixDuration,
  fmtMixDuration,
  paceHint,
  dayKey,
  artistLine,
  type Mix,
} from './mixes';
export { applyMixEdit, clearMixEdit, isEdited, loadMixEdit, moveInMix, removeFromMix, saveMixEdit, type MixEdit } from './edits';
export { deleteSavedMix, loadSavedMixes, saveMix, savedToMix, type SavedMix } from './saved';
export {
  calibrateStride,
  goalPaceMinPerKm,
  goalSpeedMps,
  simulatedCalibration,
  targetCadenceFor,
  DEFAULT_STRIDE_M,
  type CalibrationSample,
} from './goal';
// --- Lane B: Deezer API, real music, adaptive playlists
export {
  importDeezerPlaylist,
  startImport,
  pushToEngine,
  buildPlaylistWithImports,
  type ImportJob,
  type ImportOptions,
  type ImportProgress,
  type ImportResult,
  type ImportStatus,
  type ImportFailure,
} from './importDeezer';
export {
  adaptiveNext,
  rankCandidates,
  gapQueries,
  wantedFor,
  MATCH_TOL,
  type AdaptiveContext,
  type AdaptiveMode,
  type AdaptiveOptions,
  type AdaptivePlan,
  type AdaptiveResult,
  type Candidate,
  type GapQuery,
} from './adaptive';
export {
  recordLike,
  recordSkip,
  getTaste,
  subscribeTaste,
  resetTaste,
  isLiked,
  topArtists,
  type Taste,
  type TasteArtist,
  type TasteTrackRef,
} from './taste';
export { parseDeezerRef, deezerToTrack, isPlayable, previewFile, DeezerError } from '../deezer/client';
export { analyseDeezerTrack } from '../deezer/analyse';
export type { FouleeTrack, AnalysedBy, DeezerTrack } from '../deezer/types';
export { ERAS, GENRES, MOODS, MUSIC_OPTIONS, isEmptyPrefs, localParseMusicPrompt, normalizeText, sanitizePrefs } from './parse';

import { priorityOf } from './priority';
export { PICKS, CLASSICS, priorityOf } from './priority';

const BASE = import.meta.env.BASE_URL ?? '/';
let catalogPromise: Promise<Track[]> | null = null;

/** Track metadata from catalog.json (no audio decoding). Cached; [] if missing. */
export function loadCatalog(): Promise<Track[]> {
  if (!catalogPromise) {
    catalogPromise = (async () => {
      try {
        const r = await fetch(BASE + 'catalog.json', { cache: 'no-store' });
        if (!r.ok) return [];
        const j = (await r.json()) as { tracks?: Track[] };
        // provenance for the UI ("analysé par beat_this" vs "analysé dans le navigateur")
        return Array.isArray(j.tracks)
          ? j.tracks.map((t): FouleeTrack => ({ analysed: 'beat_this', source: 'catalog', ...t, priority: priorityOf(t) }))
          : [];
      } catch {
        return [];
      }
    })();
    catalogPromise.then((t) => {
      if (!t.length) catalogPromise = null; // retry next time
    });
  }
  return catalogPromise;
}

/** POST /api/music (Claude, when the dev server has a key) with a short timeout, else the local parser. */
export async function parseMusicPrompt(text: string): Promise<MusicPrefs> {
  const local = localParseMusicPrompt(text);
  if (!text.trim()) return local;
  try {
    const ctrl = new AbortController();
    const timer = setTimeout(() => ctrl.abort(), 6000);
    const r = await fetch(BASE + 'api/music', {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ text }),
      signal: ctrl.signal,
    }).finally(() => clearTimeout(timer));
    if (r.status === 200) {
      const p = sanitizePrefs(await r.json(), text);
      if (p && (p.genres.length || p.eras.length || p.moods.length)) return p;
    }
  } catch {
    /* offline / no server: local parser */
  }
  return local;
}

export interface SearchOptions {
  limit?: number;
  /** Also analyse the results in the browser (only playable ones are returned). */
  analyse?: boolean;
  onProgress?: (done: number, total: number) => void;
  signal?: AbortSignal;
}

/**
 * Deezer search (through the dev proxy). Without `analyse`, returns metadata-only tracks (beats: [], not
 * playable yet: call analyseDeezerTrack). With `analyse: true`, returns engine-ready tracks.
 */
export async function searchDeezer(q: string, opts: SearchOptions = {}): Promise<FouleeTrack[]> {
  const list = (await deezerApi.search(q, opts.limit ?? 20, opts.signal)).filter(hasPreview);
  const tracks = list.map((d) => deezerToTrack(d, `Recherche « ${q} »`));
  if (!opts.analyse) return tracks;
  let done = 0;
  const res = await runPool(
    tracks,
    3,
    async (t) => {
      const r = await analyseDeezerTrack(t, opts.signal);
      opts.onProgress?.(++done, tracks.length);
      return r.track;
    },
    opts.signal,
  );
  return res.flatMap((r) => (r.status === 'fulfilled' && isPlayable(r.value) ? [r.value] : []));
}

/** Deezer chart (top tracks right now), metadata only. */
export async function deezerChart(limit = 25): Promise<FouleeTrack[]> {
  return (await deezerApi.chart(limit)).filter(hasPreview).map((d) => deezerToTrack(d, 'Top Deezer'));
}
