import { describe, expect, it } from 'vitest';
import { filterTracks } from './assets';
import { pickTrack } from './selection';
import { normalizeTarget, targetLineId } from './target';
import type { Track } from './types';

const has = (ids: string[]) => (id: string) => ids.includes(id);

describe('targetLineId', () => {
  it('nearest run_target_cadence_<n> that exists', () => {
    const all = [150, 155, 160, 165, 170, 175, 180, 185, 190, 195].map((n) => `run_target_cadence_${n}`);
    expect(targetLineId(174, has(all))).toBe('run_target_cadence_175');
    expect(targetLineId(172, has(all))).toBe('run_target_cadence_170');
    expect(targetLineId(130, has(all))).toBe('run_target_cadence_150');
    expect(targetLineId(174, has(['run_target_cadence_160', 'run_target_cadence_190']))).toBe('run_target_cadence_160');
  });
  it('falls back to the generic line, else null', () => {
    expect(targetLineId(174, has(['run_target_cadence']))).toBe('run_target_cadence');
    expect(targetLineId(174, has([]))).toBeNull();
  });
});

describe('normalizeTarget', () => {
  it('rounds and clamps, null stays null', () => {
    expect(normalizeTarget(173.9)).toBe(174);
    expect(normalizeTarget(250)).toBe(200);
    expect(normalizeTarget(90)).toBe(120);
    expect(normalizeTarget(null)).toBeNull();
    expect(normalizeTarget(Number.NaN)).toBeNull();
  });
});

function tr(id: number, bpm: number, stepsPerBeat: 1 | 2 = 2): Track {
  return { id, title: `t${id}`, artist: 'a', cover: '', file: '', duration: 30, bpm, beats: [], downbeats: [], hookStart: 0, energy: 0.5, calm: false, stepsPerBeat };
}

describe('filterTracks (loadEngine trackIds)', () => {
  const cat = [tr(1, 80), tr(2, 87), tr(3, 95)];
  it('keeps only the ids, in catalog order', () => {
    expect(filterTracks(cat, [3, 1]).map((t) => t.id)).toEqual([1, 3]);
  });
  it('no ids or no match → whole catalog', () => {
    expect(filterTracks(cat, undefined)).toBe(cat);
    expect(filterTracks(cat, [])).toBe(cat);
    expect(filterTracks(cat, [99])).toBe(cat);
  });
});

describe('target cadence selection', () => {
  it('picks at the target, not at the live pace', () => {
    const cat = [tr(1, 80), tr(2, 87), tr(3, 95)];
    // the engine passes targetCadence (174) as targetPace when a goal is set, even if pace is 160
    expect(pickTrack(cat, { targetPace: 174, mode: 'run' })?.id).toBe(2);
    expect(pickTrack(cat, { targetPace: 160, mode: 'run' })?.id).toBe(1);
  });
});
