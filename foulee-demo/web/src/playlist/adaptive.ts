// Adaptive playlist (lane B): given the live context, rank the next tracks and, when the pool has nothing
// within 4 % of the wanted cadence, fill the BPM gap from Deezer (liked artists' top tracks, then a genre
// search), analysing the new previews in the browser. Pure ranking is sync and unit-tested; I/O is injected.
import { analyseDeezerTrack, runPool } from '../deezer/analyse';
import { deezerApi, deezerToTrack, hasPreview, isPlayable } from '../deezer/client';
import type { DeezerTrack, FouleeTrack } from '../deezer/types';
import type { MusicPrefs } from '../session/types';
import { cadenceOf, scoreTrack } from './build';
import { isEmptyPrefs } from './parse';
import { artistKey, artistScore, getTaste, topArtists, type Taste } from './taste';

export type AdaptiveMode = 'run' | 'recup' | 'sprint' | 'gym_set' | 'gym_rest';

export interface AdaptiveContext {
  mode: AdaptiveMode;
  /** Live pace (spm). */
  cadence?: number | null;
  /** Run-goal cadence (spm); wins over the live pace in run / sprint. */
  targetCadence?: number | null;
  /** Tracks the engine can play now (catalog + imported + previously fetched). */
  pool: FouleeTrack[];
  currentId?: number | null;
  /** Ids played this session, newest last. */
  recentIds?: number[];
  /** Extra skips / likes on top of the persisted taste (e.g. this session only). */
  skipped?: number[];
  liked?: number[];
  /** Seconds since the session started. */
  elapsedSec?: number;
  prefs?: MusicPrefs;
  /** Defaults to the persisted taste. */
  taste?: Taste;
}

export interface Candidate {
  track: FouleeTrack;
  score: number;
  /** |cadence − wanted| / wanted, null when the mode has no cadence (gym). */
  cadenceErr: number | null;
  /** Short French reasons for the UI ("Cadence 172 ≈ 174 spm", "Tu aimes Drake"…). */
  reasons: string[];
}

export type GapQuery =
  | { kind: 'artistTop'; artistId: number; label: string }
  | { kind: 'search'; q: string; label: string };

export interface AdaptivePlan {
  wantCadence: number | null;
  wantEnergy: number;
  candidates: Candidate[];
  /** True when nothing playable sits within MATCH_TOL of the wanted cadence. */
  gap: boolean;
  queries: GapQuery[];
  /** One French line for the UI. */
  label: string;
}

export interface AdaptiveResult extends AdaptivePlan {
  /** Newly fetched + analysed playable tracks (push them to the engine with addTracks). */
  added: FouleeTrack[];
  /** Deezer tracks fetched but unusable (no preview / weak beat grid). */
  rejected: number;
}

export const MATCH_TOL = 0.04;
const RECUP_CADENCE = 140;

const GENRE_QUERY: Record<string, string> = {
  'rap-us': 'hip hop',
  'rap-fr': 'rap francais',
  rnb: 'rnb',
  pop: 'pop hits',
  electro: 'electro',
  rock: 'rock',
};

/** Cadence (spm) and energy (0–1) the mode asks for. Energy climbs a little over a long session. */
export function wantedFor(ctx: AdaptiveContext): { cadence: number | null; energy: number } {
  const base = ctx.targetCadence ?? ctx.cadence ?? null;
  const ramp = Math.min(1, (ctx.elapsedSec ?? 0) / 1800) * 0.15;
  switch (ctx.mode) {
    case 'sprint':
      return { cadence: base != null ? Math.min(200, Math.max(base + 8, base * 1.05)) : 180, energy: 0.95 };
    case 'recup':
      return { cadence: RECUP_CADENCE, energy: 0.1 };
    case 'gym_set':
      return { cadence: null, energy: 0.85 };
    case 'gym_rest':
      return { cadence: null, energy: 0.15 };
    default:
      return { cadence: base, energy: 0.6 + ramp };
  }
}

/** Pure ranking of the pool for the context. */
export function rankCandidates(ctx: AdaptiveContext): AdaptivePlan {
  const taste = ctx.taste ?? getTaste();
  const want = wantedFor(ctx);
  const skipped = new Set([...(ctx.skipped ?? []), ...taste.skipped]);
  const liked = new Set([...(ctx.liked ?? []), ...taste.liked]);
  const recent = ctx.recentIds ?? [];
  const usePrefs = ctx.prefs && !isEmptyPrefs(ctx.prefs);
  const calmMode = ctx.mode === 'recup' || ctx.mode === 'gym_rest';

  const candidates: Candidate[] = [];
  for (const t of ctx.pool) {
    if (t.id === ctx.currentId || !isPlayable(t)) continue;
    const reasons: string[] = [];
    let s = 0;
    let err: number | null = null;
    if (want.cadence != null) {
      const c = cadenceOf(t);
      err = Math.abs(c - want.cadence) / want.cadence;
      if (err <= MATCH_TOL) {
        s += 3 * (1 - err / MATCH_TOL) + 1;
        reasons.push(`Cadence ${Math.round(c)} ≈ ${Math.round(want.cadence)} spm`);
      } else s -= err * 12;
    }
    const de = Math.abs(t.energy - want.energy);
    s -= 2 * de;
    if (de < 0.2) reasons.push(want.energy > 0.7 ? 'Énergie haute' : want.energy < 0.3 ? 'Ambiance calme' : 'Bonne énergie');
    if (calmMode && t.calm) {
      s += 1.2;
      reasons.push('Morceau calme');
    }
    if (ctx.mode === 'gym_set' && t.genre && ['rap-us', 'electro', 'rock'].includes(t.genre)) s += 0.3;
    const a = artistScore(taste, t.artist);
    if (a !== 0) {
      s += 0.6 * a;
      reasons.push(a > 0 ? `Tu aimes ${t.artist}` : `Moins de ${t.artist}`);
    }
    if (liked.has(t.id)) {
      s += 1.5;
      reasons.push('Dans tes favoris');
    }
    if (skipped.has(t.id)) {
      s -= 4;
      reasons.push('Passé');
    }
    const ri = recent.lastIndexOf(t.id);
    if (ri >= 0) {
      s -= 2.5 * ((ri + 1) / recent.length);
      reasons.push('Déjà écouté');
    }
    if (usePrefs) {
      const p = scoreTrack(t, ctx.prefs!);
      s += 0.3 * p;
      if (p >= 3) reasons.push('Ton style');
    }
    if (t.analysed === 'browser' && (t.beatConfidence ?? 1) < 0.5) s -= 1;
    if (t.source === 'deezer' && t.origin?.startsWith('Playlist')) s += 0.4; // the user's own import
    candidates.push({ track: t, score: Math.round(s * 1000) / 1000, cadenceErr: err, reasons });
  }
  candidates.sort((x, y) => y.score - x.score);

  const gap =
    want.cadence != null &&
    !candidates.some((c) => c.cadenceErr != null && c.cadenceErr <= MATCH_TOL && !skipped.has(c.track.id) && c.track.id !== ctx.currentId);
  const queries = gap ? gapQueries(ctx, taste) : [];
  const label =
    want.cadence == null
      ? ctx.mode === 'gym_rest'
        ? 'Repos : morceaux calmes'
        : 'Série : morceaux qui envoient'
      : gap
        ? `Aucun morceau à ${Math.round(want.cadence)} spm : recherche sur Deezer`
        : `${candidates.filter((c) => (c.cadenceErr ?? 1) <= MATCH_TOL).length} morceaux à ${Math.round(want.cadence)} spm`;
  return { wantCadence: want.cadence, wantEnergy: want.energy, candidates, gap, queries, label };
}

/** Deezer searches that may fill a BPM gap, most personal first. */
export function gapQueries(ctx: AdaptiveContext, taste: Taste = ctx.taste ?? getTaste()): GapQuery[] {
  const out: GapQuery[] = [];
  const seen = new Set<string>();
  for (const a of topArtists(taste, 3)) {
    if (a.id) out.push({ kind: 'artistTop', artistId: a.id, label: `Top ${a.name}` });
    else out.push({ kind: 'search', q: `artist:"${a.name}"`, label: `Top ${a.name}` });
    seen.add(artistKey(a.name));
  }
  // artists of the pool tracks closest to the wanted cadence (same "family" of sound)
  const current = ctx.pool.find((t) => t.id === ctx.currentId);
  if (current && !seen.has(artistKey(current.artist)) && artistScore(taste, current.artist) >= 0) {
    out.push(
      current.artistId
        ? { kind: 'artistTop', artistId: current.artistId, label: `Top ${current.artist}` }
        : { kind: 'search', q: `artist:"${current.artist}"`, label: `Top ${current.artist}` },
    );
  }
  const genres = ctx.prefs?.genres?.length ? ctx.prefs.genres : current?.genre ? [current.genre] : ['rap-us'];
  const moodWord = ctx.mode === 'recup' ? 'chill' : ctx.mode === 'sprint' ? 'workout' : 'running';
  for (const g of genres.slice(0, 2)) {
    const w = GENRE_QUERY[g] ?? g;
    out.push({ kind: 'search', q: `${w} ${moodWord}`, label: `Recherche « ${w} ${moodWord} »` });
  }
  return out;
}

export interface AdaptiveApi {
  search(q: string, limit?: number): Promise<DeezerTrack[]>;
  artistTop(id: number, limit?: number): Promise<DeezerTrack[]>;
}

export interface AdaptiveOptions {
  /** false: rank only, never call Deezer. */
  fetch?: boolean;
  /** Max new previews analysed per call (each is a ~500 kB download + ~100 ms of DSP). */
  maxAnalyse?: number;
  concurrency?: number;
  /** Stop searching once this many new tracks match the cadence. */
  enough?: number;
  signal?: AbortSignal;
  onProgress?: (p: { phase: 'search' | 'analyse'; label: string; done: number; total: number }) => void;
  api?: AdaptiveApi;
  analyse?: (t: FouleeTrack, signal?: AbortSignal) => Promise<{ track: FouleeTrack }>;
}

/**
 * Next candidates for the context. When there is a BPM gap, fetches Deezer tracks (queries in order),
 * analyses up to `maxAnalyse` new previews (concurrency 3) and returns them in `added` and in the ranking.
 */
export async function adaptiveNext(ctx: AdaptiveContext, opts: AdaptiveOptions = {}): Promise<AdaptiveResult> {
  const plan = rankCandidates(ctx);
  if (!plan.gap || opts.fetch === false || plan.wantCadence == null) return { ...plan, added: [], rejected: 0 };
  const api = opts.api ?? deezerApi;
  const analyse = opts.analyse ?? analyseDeezerTrack;
  const maxAnalyse = opts.maxAnalyse ?? 8;
  const enough = opts.enough ?? 2;
  const taste = ctx.taste ?? getTaste();
  const known = new Set(ctx.pool.map((t) => t.id));
  const skipped = new Set([...(ctx.skipped ?? []), ...taste.skipped]);
  const added: FouleeTrack[] = [];
  let rejected = 0;
  let analysedCount = 0;
  const want = plan.wantCadence;

  for (const q of plan.queries) {
    if (opts.signal?.aborted || analysedCount >= maxAnalyse) break;
    if (added.filter((t) => Math.abs(cadenceOf(t) - want) / want <= MATCH_TOL).length >= enough) break;
    opts.onProgress?.({ phase: 'search', label: q.label, done: analysedCount, total: maxAnalyse });
    let found: DeezerTrack[] = [];
    try {
      found = q.kind === 'artistTop' ? await api.artistTop(q.artistId, 15) : await api.search(q.q, 25);
    } catch {
      continue;
    }
    const fresh = found
      .filter((d) => !known.has(d.id) && !skipped.has(d.id) && hasPreview(d) && artistScore(taste, d.artist?.name ?? '') > -1.5)
      // share the budget between queries so one artist does not use it all
      .slice(0, Math.min(maxAnalyse - analysedCount, Math.max(3, Math.ceil(maxAnalyse / plan.queries.length))));
    for (const d of fresh) known.add(d.id);
    const tracks = fresh.map((d) => deezerToTrack(d, q.label));
    let done = 0;
    const res = await runPool(
      tracks,
      opts.concurrency ?? 3,
      async (t) => {
        const r = await analyse(t, opts.signal);
        done++;
        opts.onProgress?.({ phase: 'analyse', label: `${t.artist} – ${t.title}`, done: analysedCount + done, total: maxAnalyse });
        return r.track;
      },
      opts.signal,
    );
    analysedCount += tracks.length;
    for (const r of res) {
      if (r.status === 'fulfilled' && isPlayable(r.value) && (r.value.beatConfidence ?? 1) >= 0.25) added.push(r.value);
      else rejected++;
    }
  }
  if (!added.length) return { ...plan, added, rejected };
  const next = rankCandidates({ ...ctx, pool: [...ctx.pool, ...added] });
  const matching = added.filter((t) => Math.abs(cadenceOf(t) - want) / want <= MATCH_TOL).length;
  const label = matching
    ? `+${matching} morceau${matching > 1 ? 'x' : ''} Deezer à ${Math.round(want)} spm`
    : `+${added.length} morceau${added.length > 1 ? 'x' : ''} Deezer (le plus proche de ${Math.round(want)} spm)`;
  return { ...next, queries: plan.queries, added, rejected, label };
}
