import { describe, expect, it } from 'vitest';
import type { Track } from '../engine/types';
import { deleteSavedMix, loadSavedMixes, saveMix, savedToMix } from './saved';

const tr = (id: number) => ({ id, title: `T${id}`, artist: `A${id}`, bpm: 120, cover: `c${id}` }) as unknown as Track;
function memory() {
  const m = new Map<string, string>();
  return { getItem: (k: string) => m.get(k) ?? null, setItem: (k: string, v: string) => void m.set(k, v) };
}

describe('saved playlists', () => {
  it('saves newest first, without duplicates, and deletes', () => {
    const kv = memory();
    saveMix('Course du 28', [tr(1), tr(2)], kv, 1);
    saveMix('Muscu du 28', [tr(3)], kv, 2);
    saveMix('Course du 28', [tr(1), tr(2)], kv, 3);
    const list = loadSavedMixes(kv);
    expect(list.map((x) => x.title)).toEqual(['Course du 28', 'Muscu du 28']);
    expect(deleteSavedMix(list[0].id, kv).map((x) => x.title)).toEqual(['Muscu du 28']);
  });

  it('turns into a mix with the tracks it can find, in order', () => {
    const kv = memory();
    const [s] = saveMix('Course', [tr(2), tr(9), tr(1)], kv, 1);
    const m = savedToMix(s, [tr(1), tr(2)]);
    expect(m?.kind).toBe('saved');
    expect(m?.tracks.map((t) => t.id)).toEqual([2, 1]);
    expect(savedToMix(s, [])).toBeNull();
  });

  it('reads garbage as an empty list', () => {
    const kv = memory();
    kv.setItem('cadence.savedMixes', 'nope');
    expect(loadSavedMixes(kv)).toEqual([]);
  });
});
