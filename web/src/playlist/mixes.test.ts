import { describe, expect, it } from 'vitest';
import type { Track } from '../engine/types';
import { CADENCE_BINS, cadenceOf } from './build';
import { artistLine, dailyMixes, flowMix, fmtMixDuration, mixDuration, mixPool, paceHint, seeded, topUpPool } from './mixes';

const GENRES = ['rap-fr', 'rap-us', 'pop', 'rnb', 'electro', 'rock'];
const ERAS = ['90s', '2000s', '2010s', '2020s'];
const MOODS = ['fun', 'energie', 'motivation', 'detente'];
const catalog: Track[] = Array.from({ length: 300 }, (_, i) => ({
  id: 1000 + i,
  title: `T${i}`,
  artist: `Artist ${i % 97}`,
  cover: `c${i}.jpg`,
  file: `audio/tracks/${i}.mp3`,
  duration: 30,
  bpm: 80 + (i * 7) % 100,
  stepsPerBeat: (80 + (i * 7) % 100) >= 120 ? 1 : 2,
  beats: [],
  downbeats: [],
  hookStart: 8,
  energy: ((i * 37) % 100) / 100,
  calm: i % 23 === 0,
  genre: GENRES[i % GENRES.length],
  era: ERAS[(i >> 1) % ERAS.length],
  moods: [MOODS[i % MOODS.length]],
})) as unknown as Track[];

describe('home mixes', () => {
  it('builds five distinct Dailies of 20–25 tracks with a cover and an artist line', () => {
    const mixes = dailyMixes(catalog, '2026-11-28');
    expect(mixes).toHaveLength(5);
    expect(new Set(mixes.map((m) => m.tagline)).size).toBe(5);
    for (const m of mixes) {
      expect(m.tracks.length).toBeGreaterThanOrEqual(20);
      expect(m.tracks.length).toBeLessThanOrEqual(25);
      expect(new Set(m.tracks.map((t) => t.id)).size).toBe(m.tracks.length);
      expect(m.cover).toBeTruthy();
      expect(m.artists).toMatch(/, .*et plus$/);
    }
  });

  it('gives each Daily its identity', () => {
    const [rapFr, y2k, chill] = dailyMixes(catalog, '2026-11-28');
    expect(rapFr.tracks.every((t) => t.genre === 'rap-fr')).toBe(true);
    expect(y2k.tracks.every((t) => t.era === '2000s')).toBe(true);
    const avg = (ts: Track[]) => ts.reduce((s, t) => s + t.energy, 0) / ts.length;
    expect(avg(chill.tracks)).toBeLessThan(avg(catalog));
  });

  it('is deterministic per day and changes from one day to the next', () => {
    const ids = (d: string) => dailyMixes(catalog, d).map((m) => m.tracks.map((t) => t.id).join(','));
    expect(ids('2026-11-28')).toEqual(ids('2026-11-28'));
    expect(ids('2026-11-29')).not.toEqual(ids('2026-11-28'));
  });

  it('keeps at most two tracks per artist when the catalog allows it', () => {
    for (const m of dailyMixes(catalog, '2026-11-28')) {
      const per = new Map<string, number>();
      for (const t of m.tracks) per.set(t.artist, (per.get(t.artist) ?? 0) + 1);
      expect(Math.max(...per.values())).toBeLessThanOrEqual(2);
    }
  });

  it('builds a Flow mix for a genre', () => {
    const m = flowMix(catalog, { label: 'Rock', color: '#000', prefs: { genres: ['rock'], eras: [] } }, '2026-11-28');
    expect(m.title).toBe('Flow Rock');
    expect(m.tracks).toHaveLength(25);
    expect(m.tracks.every((t) => t.genre === 'rock')).toBe(true);
    expect(m.prefs.genres).toEqual(['rock']);
  });

  it('pool = the mix, plus same-genre fills only for missing cadences', () => {
    const mix = catalog.filter((t) => t.genre === 'rap-fr' && cadenceOf(t) >= 165 && cadenceOf(t) < 180).slice(0, 5);
    const pool = mixPool(mix, catalog);
    expect(pool.slice(0, mix.length)).toEqual(mix);
    for (const [lo, hi] of CADENCE_BINS) expect(pool.some((t) => cadenceOf(t) >= lo && cadenceOf(t) < hi)).toBe(true);
    const added = pool.slice(mix.length);
    expect(added.length).toBeGreaterThan(0);
    expect(added.filter((t) => t.genre === 'rap-fr').length).toBeGreaterThanOrEqual(added.length - 2);
    // a mix that already covers everything stays as is
    const full = mixPool(pool, catalog);
    expect(full).toEqual(pool);
  });

  it('formats duration, artists and pace hints', () => {
    expect(fmtMixDuration(48 * 60)).toBe('48 min');
    expect(fmtMixDuration(72 * 60)).toBe('1 h 12 min');
    expect(mixDuration(catalog.slice(0, 10))).toBeGreaterThan(200); // previews play once (≈ 30 s each)
    expect(artistLine([{ artist: 'A feat. B' }, { artist: 'A' }, { artist: 'C' }] as Track[])).toBe('A, C');
    expect(paceHint({ bpm: 80, stepsPerBeat: 2 } as Track)).toBe('Endurance');
    expect(paceHint({ bpm: 185, stepsPerBeat: 1 } as Track)).toBe('Sprint');
    const r = seeded('x');
    expect(r()).toBe(seeded('x')());
  });
});

describe('mix names', () => {
  it('names Dailies with their identity and Flows by genre', async () => {
    const { mixName } = await import('./mixes');
    expect(mixName({ kind: 'daily', title: 'Daily 1', tagline: 'Rap FR énergie' })).toBe('Daily 1 · Rap FR énergie');
    expect(mixName({ kind: 'flow', title: 'Flow Rock', tagline: 'Rock' })).toBe('Flow Rock');
  });
});

describe('topUpPool (strict no-repeat, previews played once)', () => {
  const mk = (id: number) =>
    ({ id, title: `S${id}`, artist: 'A', bpm: 86, stepsPerBeat: 2, genre: 'rap-fr', energy: 0.5, calm: false, duration: 30 } as Track);
  const pool = [1, 2, 3, 4].map((i) => mk(i));
  const catalog = [
    ...pool,
    { ...mk(10), title: 'S1' }, // same song as 1 under another id
    { ...mk(11), genre: 'rock' },
    mk(12),
    { ...mk(13), bpm: 110 },
  ];

  it('nothing while enough unplayed songs are left', () => {
    expect(topUpPool(catalog, pool, [1], { min: 3 })).toEqual([]);
  });

  it('adds catalog tracks not in the pool (by id nor title + artist), same genre and cadence first', () => {
    const add = topUpPool(catalog, pool, [1, 2, 3], { cadence: 172, min: 3, batch: 2, rand: () => 0.5 });
    expect(add.map((t) => t.id)).toEqual([12, 13]);
    expect(add.some((t) => t.id === 10)).toBe(false);
  });
});
