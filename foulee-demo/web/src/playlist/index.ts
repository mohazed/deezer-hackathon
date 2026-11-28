// Lane 4 → all: catalog, music prefs, session playlist, run-goal math (CONTRACT.md Revision 3).
import type { Track } from '../engine/types';
import type { MusicPrefs } from '../session/types';
import { localParseMusicPrompt, sanitizePrefs } from './parse';

export { buildPlaylist, buildPlaylistSync, cadenceOf, scoreTrack, CADENCE_BINS, MIN_TRACKS } from './build';
export {
  calibrateStride,
  goalPaceMinPerKm,
  goalSpeedMps,
  simulatedCalibration,
  targetCadenceFor,
  DEFAULT_STRIDE_M,
  type CalibrationSample,
} from './goal';
export { ERAS, GENRES, MOODS, MUSIC_OPTIONS, isEmptyPrefs, localParseMusicPrompt, normalizeText, sanitizePrefs } from './parse';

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
        return Array.isArray(j.tracks) ? j.tracks : [];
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
