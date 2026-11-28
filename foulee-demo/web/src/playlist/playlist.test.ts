import { describe, expect, it } from 'vitest';
import type { Track } from '../engine/types';
import { buildPlaylistSync, buildPlaylist, cadenceOf, CADENCE_BINS, MAX_TRACKS, MIN_TRACKS } from './build';
import { localParseMusicPrompt } from './parse';
import catalogJson from '../../public/catalog.json';

const catalog = (catalogJson as unknown as { tracks: Track[] }).tracks;
const prefs = (q: string) => localParseMusicPrompt(q);

function coversBins(list: Track[]) {
  return CADENCE_BINS.every(([lo, hi]) => list.some((t) => cadenceOf(t) >= lo && cadenceOf(t) < hi));
}

describe('catalog', () => {
  it('every track is tagged', () => {
    expect(catalog.length).toBeGreaterThanOrEqual(40);
    for (const t of catalog) {
      expect(t.genre).toBeTruthy();
      expect(t.era).toBeTruthy();
      expect(t.moods?.length).toBeGreaterThan(0);
    }
    expect(catalog.some((t) => t.artist === 'Mariah Carey')).toBe(true);
    // the catalog itself covers every bin
    expect(coversBins(catalog)).toBe(true);
  });
});

describe('buildPlaylist', () => {
  it('R&B années 2000 → R&B first, coverage kept', () => {
    const list = buildPlaylistSync(prefs('R&B années 2000'), catalog);
    expect(list.length).toBeGreaterThanOrEqual(MIN_TRACKS);
    expect(list[0].genre).toBe('rnb');
    expect(list[0].era).toBe('2000s');
    expect(list.slice(0, 5).every((t) => t.genre === 'rnb')).toBe(true);
    expect(coversBins(list)).toBe(true);
    expect(list.some((t) => t.calm)).toBe(true);
    expect(new Set(list.map((t) => t.id)).size).toBe(list.length);
  });
  it('music choice changes the playlist', () => {
    const a = buildPlaylistSync(prefs('du rap US qui motive'), catalog).slice(0, 6).map((t) => t.id);
    const b = buildPlaylistSync(prefs('de la pop'), catalog).slice(0, 6).map((t) => t.id);
    expect(a).not.toEqual(b);
    expect(buildPlaylistSync(prefs('de la pop'), catalog)[0].genre).toBe('pop');
  });
  it('un truc calme → calm/detente tracks first', () => {
    const list = buildPlaylistSync(prefs('un truc calme'), catalog);
    expect(list[0].moods).toContain('detente');
    expect(coversBins(list)).toBe(true);
  });
  it('empty prefs → rap US', () => {
    const list = buildPlaylistSync({ genres: [], eras: [], moods: [] }, catalog);
    expect(list[0].genre).toBe('rap-us');
    expect(list.length).toBeLessThanOrEqual(MAX_TRACKS);
  });
  it('small catalog → whole catalog, never empty', async () => {
    const small = catalog.slice(0, 3);
    expect((await buildPlaylist(prefs('rock'), small)).length).toBe(3);
    expect(await buildPlaylist(prefs('rock'), [])).toEqual([]);
  });
});

describe('hand-picked tracks', () => {
  it('fill a matching rap US playlist', async () => {
    const { priorityOf, PICKS } = await import('./priority');
    const tagged = catalog.map((t) => ({ ...t, priority: priorityOf(t) }));
    const inCat = PICKS['rap-us'].filter((id) => tagged.some((t) => t.id === id));
    for (let s = 1; s < 6; s++) {
      let seed = s;
      const rand = () => ((seed = (seed * 16807) % 2147483647) / 2147483647);
      const ids = buildPlaylistSync({ genres: ['rap-us'], eras: [], moods: [] }, tagged, rand).map((t) => t.id);
      const picked = ids.filter((id) => inCat.includes(id));
      // the whole matched part (capped for RAM) is made of hand-picked tracks
      expect(picked.length).toBeGreaterThanOrEqual(Math.min(inCat.length, 25));
    }
  });
});
