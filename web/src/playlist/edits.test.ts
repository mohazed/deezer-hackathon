import { describe, expect, it } from 'vitest';
import type { Track } from '../engine/types';
import { applyMixEdit, clearMixEdit, editKey, isEdited, loadMixEdit, moveInMix, removeFromMix, saveMixEdit } from './edits';

const tr = (id: number) => ({ id, title: `T${id}`, artist: 'A', bpm: 120 }) as unknown as Track;
const tracks = [1, 2, 3, 4].map(tr);
const ids = (ts: Track[]) => ts.map((t) => t.id);

function memory() {
  const m = new Map<string, string>();
  return {
    getItem: (k: string) => m.get(k) ?? null,
    setItem: (k: string, v: string) => void m.set(k, v),
    removeItem: (k: string) => void m.delete(k),
    m,
  };
}

describe('playlist edits', () => {
  it('leaves the mix as is without an edit', () => {
    expect(applyMixEdit(tracks, null)).toBe(tracks);
  });

  it('removes a track and keeps the others in order', () => {
    const e = removeFromMix(null, tracks, 2);
    expect(ids(applyMixEdit(tracks, e))).toEqual([1, 3, 4]);
    expect(isEdited(e)).toBe(true);
  });

  it('reorders, then removes, on the displayed list', () => {
    let e = moveInMix(null, tracks, 3, 0);
    let shown = applyMixEdit(tracks, e);
    expect(ids(shown)).toEqual([4, 1, 2, 3]);
    e = removeFromMix(e, shown, 1);
    shown = applyMixEdit(tracks, e);
    expect(ids(shown)).toEqual([4, 2, 3]);
    e = moveInMix(e, shown, 0, 2);
    expect(ids(applyMixEdit(tracks, e))).toEqual([2, 3, 4]);
  });

  it('keeps tracks the edit does not know at the end', () => {
    const e = { order: [3, 1], removed: [] };
    expect(ids(applyMixEdit([...tracks, tr(5)], e))).toEqual([3, 1, 2, 4, 5]);
  });

  it('ignores out-of-range moves', () => {
    expect(ids(applyMixEdit(tracks, moveInMix(null, tracks, 0, 9)))).toEqual([1, 2, 3, 4]);
  });

  it('persists per mix and day, and resets', () => {
    const kv = memory();
    const e = removeFromMix(null, tracks, 3);
    saveMixEdit('daily-1', '2026-11-28', e, kv);
    expect(kv.m.has(editKey('daily-1', '2026-11-28'))).toBe(true);
    expect(loadMixEdit('daily-1', '2026-11-28', kv)).toEqual(e);
    expect(loadMixEdit('daily-1', '2026-11-29', kv)).toBeNull();
    expect(loadMixEdit('daily-2', '2026-11-28', kv)).toBeNull();
    clearMixEdit('daily-1', '2026-11-28', kv);
    expect(loadMixEdit('daily-1', '2026-11-28', kv)).toBeNull();
  });

  it('survives bad storage content', () => {
    const kv = memory();
    kv.setItem(editKey('x', 'd'), '{not json');
    expect(loadMixEdit('x', 'd', kv)).toBeNull();
    kv.setItem(editKey('x', 'd'), JSON.stringify({ order: [1, 'a'], removed: null }));
    expect(loadMixEdit('x', 'd', kv)).toEqual({ order: [1], removed: [] });
  });
});
