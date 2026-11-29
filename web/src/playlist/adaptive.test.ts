import { describe, expect, it, vi } from 'vitest';
import type { DeezerTrack, FouleeTrack } from '../deezer/types';
import { adaptiveNext, gapQueries, rankCandidates, wantedFor } from './adaptive';
import { buildPlaylistWithImports, importDeezerPlaylist, pushToEngine, startImport, type ImportApi } from './importDeezer';
import { applyLike, applySkip, artistScore, emptyTaste, topArtists } from './taste';

function grid(bpm: number, n = 40): { beats: number[]; downbeats: number[] } {
  const beats = Array.from({ length: n }, (_, i) => Math.round((0.2 + (i * 60) / bpm) * 1000) / 1000);
  return { beats, downbeats: beats.filter((_, i) => i % 4 === 0) };
}

function tr(id: number, bpm: number, o: Partial<FouleeTrack> = {}): FouleeTrack {
  return {
    id,
    title: `T${id}`,
    artist: o.artist ?? `A${id}`,
    cover: '',
    file: `audio/tracks/${id}.mp3`,
    duration: 30,
    bpm,
    stepsPerBeat: bpm >= 100 ? 1 : 2,
    ...grid(bpm),
    hookStart: 4,
    energy: 0.6,
    calm: false,
    ...o,
  };
}

function dz(id: number, artist = 'Drake', artistId = 246791): DeezerTrack {
  return { id, title: `D${id}`, duration: 200, preview: 'https://x/p.mp3', readable: true, artist: { id: artistId, name: artist }, album: { id: 1, title: 'Al', cover_medium: 'c.jpg' } };
}

/** analyse mock: tempo from a table keyed by id */
function analyser(bpmById: Record<number, number>) {
  return vi.fn(async (t: FouleeTrack) => {
    const bpm = bpmById[t.id];
    if (!bpm) throw new Error('decode failed');
    return { track: { ...t, bpm, stepsPerBeat: (bpm >= 100 ? 1 : 2) as 1 | 2, ...grid(bpm), hookStart: 4, energy: 0.7, analysed: 'browser' as const, beatConfidence: 0.8 } };
  });
}

const pool = [tr(1, 80), tr(2, 85), tr(3, 90), tr(4, 72, { calm: true, energy: 0.1 }), tr(5, 128, { energy: 0.9 })];

describe('taste', () => {
  it('like boosts the artist, skip demotes and wins over a like of the same track', () => {
    let t = applyLike(emptyTaste(), { id: 1, artist: 'Drake', artistId: 246791 });
    t = applyLike(t, { id: 2, artist: 'Drake' });
    expect(artistScore(t, 'drake')).toBe(2);
    expect(topArtists(t)[0]).toMatchObject({ name: 'Drake', id: 246791 });
    t = applySkip(t, { id: 2, artist: 'Drake' });
    expect(t.liked).toEqual([1]);
    expect(t.skipped).toEqual([2]);
    expect(artistScore(t, 'Drake')).toBeCloseTo(1.4);
  });
});

describe('rankCandidates', () => {
  it('prefers the track matching the cadence (half-time: bpm × 2)', () => {
    const p = rankCandidates({ mode: 'run', cadence: 170, pool, taste: emptyTaste() });
    expect(p.candidates[0].track.id).toBe(2);
    expect(p.gap).toBe(false);
    expect(p.candidates[0].reasons[0]).toMatch(/Cadence 170/);
  });

  it('target cadence wins over the live pace', () => {
    const p = rankCandidates({ mode: 'run', cadence: 150, targetCadence: 180, pool, taste: emptyTaste() });
    expect(p.candidates[0].track.id).toBe(3);
  });

  it('récup picks the calm low-energy track near 140 spm', () => {
    const p = rankCandidates({ mode: 'recup', cadence: 175, pool, taste: emptyTaste() });
    expect(p.candidates[0].track.id).toBe(4);
  });

  it('gym rest has no cadence and wants calm; gym set wants energy', () => {
    expect(wantedFor({ mode: 'gym_rest', pool }).cadence).toBeNull();
    expect(rankCandidates({ mode: 'gym_rest', pool, taste: emptyTaste() }).candidates[0].track.id).toBe(4);
    expect(rankCandidates({ mode: 'gym_set', pool, taste: emptyTaste() }).candidates[0].track.id).toBe(5);
  });

  it('likes boost and skips demote, recently played is pushed down, current is excluded', () => {
    const same = [tr(10, 85, { artist: 'Drake' }), tr(11, 85, { artist: 'Eminem' })];
    let taste = applyLike(emptyTaste(), { id: 99, artist: 'Eminem' });
    expect(rankCandidates({ mode: 'run', cadence: 170, pool: same, taste }).candidates[0].track.id).toBe(11);
    taste = applySkip(taste, { id: 11, artist: 'Eminem' });
    expect(rankCandidates({ mode: 'run', cadence: 170, pool: same, taste }).candidates[0].track.id).toBe(10);
    const r = rankCandidates({ mode: 'run', cadence: 170, pool: same, taste: emptyTaste(), recentIds: [10] });
    expect(r.candidates[0].track.id).toBe(11);
    const c = rankCandidates({ mode: 'run', cadence: 170, pool: same, taste: emptyTaste(), currentId: 10 });
    expect(c.candidates.map((x) => x.track.id)).toEqual([11]);
  });

  it('flags a BPM gap and builds personal queries first', () => {
    const taste = applyLike(emptyTaste(), { id: 1, artist: 'Drake', artistId: 246791 });
    const p = rankCandidates({ mode: 'run', cadence: 196, pool, taste });
    expect(p.gap).toBe(true);
    expect(p.label).toMatch(/196 spm/);
    expect(p.queries[0]).toEqual({ kind: 'artistTop', artistId: 246791, label: 'Top Drake' });
    expect(gapQueries({ mode: 'run', cadence: 196, pool, prefs: { genres: ['rock'], eras: [], moods: [] } }, emptyTaste()).at(-1)).toMatchObject({
      kind: 'search',
      q: 'rock running',
    });
  });
});

describe('adaptiveNext (mocked Deezer)', () => {
  it('fills the gap from the liked artist top tracks and stops when enough match', async () => {
    const taste = applyLike(emptyTaste(), { id: 1, artist: 'Drake', artistId: 246791 });
    const api = { artistTop: vi.fn(async () => [dz(101), dz(102), dz(103), dz(1)]), search: vi.fn(async () => [dz(201, 'X', 5)]) };
    const analyse = analyser({ 101: 98, 102: 97.5, 103: 70 });
    const r = await adaptiveNext({ mode: 'run', cadence: 196, pool, taste }, { api, analyse });
    expect(api.artistTop).toHaveBeenCalledWith(246791, 15);
    expect(api.search).not.toHaveBeenCalled(); // 2 matches found already
    expect(analyse).toHaveBeenCalledTimes(3); // dz(1) is already in the pool
    expect(r.added.map((t) => t.id).sort()).toEqual([101, 102, 103]);
    expect(r.gap).toBe(false);
    expect(r.candidates[0].track.id).toBe(101);
    expect(r.label).toMatch(/\+2 morceaux Deezer à 196 spm/);
  });

  it('falls through to the genre search, counts rejects, never calls Deezer without a gap', async () => {
    const api = { artistTop: vi.fn(async () => []), search: vi.fn(async () => [dz(301, 'Y', 7), dz(302, 'Y', 7)]) };
    const analyse = analyser({ 301: 99 });
    const r = await adaptiveNext({ mode: 'run', cadence: 198, pool, taste: emptyTaste() }, { api, analyse });
    expect(api.search).toHaveBeenCalled();
    expect(r.added.map((t) => t.id)).toEqual([301]);
    expect(r.rejected).toBe(1);
    const none = await adaptiveNext({ mode: 'run', cadence: 170, pool, taste: emptyTaste() }, { api, analyse });
    expect(none.added).toEqual([]);
    expect(api.search).toHaveBeenCalledTimes(1); // only the first call (one genre query)
  });

  it('survives Deezer errors', async () => {
    const api = { artistTop: vi.fn(async () => Promise.reject(new Error('down'))), search: vi.fn(async () => Promise.reject(new Error('down'))) };
    const r = await adaptiveNext({ mode: 'run', cadence: 198, pool, taste: emptyTaste() }, { api, analyse: analyser({}) });
    expect(r.gap).toBe(true);
    expect(r.added).toEqual([]);
  });
});

function importApi(tracks: DeezerTrack[]): ImportApi {
  return {
    playlist: vi.fn(async () => ({ title: 'Running 2026', picture: 'p.jpg', tracks })),
    album: vi.fn(async () => ({ title: 'Album', cover: 'a.jpg', tracks })),
    artistTop: vi.fn(async () => tracks),
    track: vi.fn(async () => tracks[0]),
    resolve: vi.fn(async () => 'https://www.deezer.com/fr/playlist/908622995'),
  };
}

describe('importDeezerPlaylist (mocked)', () => {
  it('parses the URL, analyses with concurrency ≤ 3, reports progress, keeps playlist order', async () => {
    const list = [dz(1), dz(2), { ...dz(3), preview: '' }, dz(4), dz(5), dz(2)];
    const api = importApi(list);
    let inFlight = 0;
    let maxInFlight = 0;
    const base = analyser({ 1: 90, 2: 85, 5: 128 });
    const analyse = vi.fn(async (t: FouleeTrack) => {
      inFlight++;
      maxInFlight = Math.max(maxInFlight, inFlight);
      await new Promise((r) => setTimeout(r, 5));
      inFlight--;
      return base(t);
    });
    const progress: string[] = [];
    const engine = { addTracks: vi.fn(async () => undefined) };
    const r = await importDeezerPlaylist('https://www.deezer.com/fr/playlist/908622995?utm_source=x', {
      api,
      analyse,
      engine,
      onProgress: (p) => progress.push(`${p.status}:${p.done}/${p.total}`),
    });
    expect(api.playlist).toHaveBeenCalledWith(908622995, 80);
    expect(maxInFlight).toBeLessThanOrEqual(3);
    expect(r.title).toBe('Running 2026');
    expect(r.noPreview).toBe(2); // empty preview + duplicate
    expect(r.tracks.map((t) => t.id)).toEqual([1, 2, 5]);
    expect(r.tracks[0]).toMatchObject({ analysed: 'browser', file: 'api/deezer/preview/1', origin: 'Playlist Running 2026' });
    expect(r.failed.map((f) => f.id)).toEqual([4]);
    expect(progress[0]).toBe('resolving:0/0');
    expect(progress.at(-1)).toBe('done:4/4');
    expect(engine.addTracks.mock.calls.flat(2).map((t) => (t as FouleeTrack).id).sort()).toEqual([1, 2, 5]);
  });

  it('resolves short links and rejects garbage', async () => {
    const api = importApi([dz(1)]);
    await importDeezerPlaylist('https://link.deezer.com/s/abc', { api, analyse: analyser({ 1: 90 }) });
    expect(api.resolve).toHaveBeenCalled();
    await expect(importDeezerPlaylist('hello', { api, analyse: analyser({}) })).rejects.toThrow(/non reconnu/);
  });

  it('job API: subscribe + cancel', async () => {
    const api = importApi([dz(1), dz(2), dz(3), dz(4), dz(5), dz(6), dz(7)]);
    const analyse = vi.fn(async (t: FouleeTrack) => {
      await new Promise((r) => setTimeout(r, 10));
      return analyser({ [t.id]: 90 })(t);
    });
    const job = startImport(123456, { api, analyse, concurrency: 1 });
    const seen: number[] = [];
    job.subscribe((p) => seen.push(p.done));
    await new Promise((r) => setTimeout(r, 25));
    job.cancel();
    const res = await job.done;
    expect(res.tracks.length).toBeGreaterThan(0);
    expect(res.tracks.length).toBeLessThan(7);
    expect(job.getState().status).toBe('cancelled');
  });
});

describe('engine + playlist helpers', () => {
  it('pushToEngine guards engines without the pool API and drops unanalysed tracks', async () => {
    expect(await pushToEngine({}, [tr(1, 90)])).toBe(false);
    const e = { addTracks: vi.fn(async () => undefined), setTracks: vi.fn(async () => undefined) };
    expect(await pushToEngine(e, [tr(1, 90), { ...tr(2, 90), beats: [] }], 'replace')).toBe(true);
    expect(e.setTracks).toHaveBeenCalledWith([expect.objectContaining({ id: 1 })]);
  });

  it('buildPlaylistWithImports keeps the imports first and fills cadence bins from the catalog', () => {
    const catalog = [tr(50, 65), tr(51, 75), tr(52, 80), tr(53, 84), tr(54, 87), tr(55, 92), tr(56, 97), tr(57, 72, { calm: true })];
    const imported = [tr(1, 90), tr(2, 91)];
    const out = buildPlaylistWithImports({ genres: [], eras: [], moods: [] }, catalog, imported);
    expect(out.slice(0, 2).map((t) => t.id)).toEqual([1, 2]);
    expect(out.length).toBeGreaterThanOrEqual(8);
    expect(out.some((t) => t.calm)).toBe(true);
  });
});
