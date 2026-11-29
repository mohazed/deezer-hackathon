// Playlist edits (pure, unit-tested in edits.test.ts): the user removes and reorders tracks of a mix, Deezer
// style. Stored per mix id and day (a Daily changes every day), in localStorage; "Réinitialiser" clears it.
import type { Track } from '../engine/types';

export interface MixEdit {
  /** track ids in the user's order (tracks missing from it keep their place at the end) */
  order: number[];
  /** track ids taken out of the playlist */
  removed: number[];
}

type KV = Pick<Storage, 'getItem' | 'setItem' | 'removeItem'>;
export const EDIT_PREFIX = 'cadence.mixEdit.';

function store(): KV | null {
  try {
    return typeof localStorage !== 'undefined' ? localStorage : null;
  } catch {
    return null;
  }
}

export const editKey = (mixId: string, day: string) => `${EDIT_PREFIX}${mixId}.${day}`;

export function loadMixEdit(mixId: string, day: string, kv: KV | null = store()): MixEdit | null {
  try {
    const raw = kv?.getItem(editKey(mixId, day));
    if (!raw) return null;
    const v = JSON.parse(raw) as Partial<MixEdit>;
    const ids = (a: unknown) => (Array.isArray(a) ? a.filter((x): x is number => typeof x === 'number') : []);
    return { order: ids(v.order), removed: ids(v.removed) };
  } catch {
    return null;
  }
}

export function saveMixEdit(mixId: string, day: string, edit: MixEdit, kv: KV | null = store()): void {
  try {
    kv?.setItem(editKey(mixId, day), JSON.stringify(edit));
  } catch {
    /* storage full or blocked: the edit lives for this screen only */
  }
}

export function clearMixEdit(mixId: string, day: string, kv: KV | null = store()): void {
  try {
    kv?.removeItem(editKey(mixId, day));
  } catch {
    /* ignore */
  }
}

/** The mix as the user left it: removed tracks out, ordered ones first in their order, the rest after. */
export function applyMixEdit(tracks: Track[], edit: MixEdit | null): Track[] {
  if (!edit) return tracks;
  const gone = new Set(edit.removed);
  const kept = tracks.filter((t) => !gone.has(t.id));
  const rank = new Map(edit.order.map((id, i) => [id, i]));
  return kept
    .map((t, i) => ({ t, i }))
    .sort((a, b) => (rank.get(a.t.id) ?? edit.order.length + a.i) - (rank.get(b.t.id) ?? edit.order.length + b.i))
    .map((x) => x.t);
}

/** Take a track out of the playlist (`shown` = the list as displayed). */
export function removeFromMix(edit: MixEdit | null, shown: Track[], id: number): MixEdit {
  const removed = [...(edit?.removed ?? []), id];
  return { order: shown.filter((t) => t.id !== id).map((t) => t.id), removed: [...new Set(removed)] };
}

/** Move the track at `from` to `to` (indexes in `shown`). */
export function moveInMix(edit: MixEdit | null, shown: Track[], from: number, to: number): MixEdit {
  const ids = shown.map((t) => t.id);
  if (from < 0 || from >= ids.length || to < 0 || to >= ids.length || from === to) return edit ?? { order: ids, removed: [] };
  const [it] = ids.splice(from, 1);
  ids.splice(to, 0, it);
  return { order: ids, removed: edit?.removed ?? [] };
}

export const isEdited = (edit: MixEdit | null) => !!edit && (edit.removed.length > 0 || edit.order.length > 0);
