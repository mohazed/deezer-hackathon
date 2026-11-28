import { describe, expect, it } from 'vitest';
import { chooseLoop, extendTrack, targetLength, toBufferTime } from './extend';
import type { Track } from './types';

// 30 s preview at 120 BPM: a beat every 0.5 s, a bar (downbeat) every 2 s
const beats = Array.from({ length: 58 }, (_, i) => 0.5 + i * 0.5);
const downbeats = beats.filter((_, i) => i % 4 === 0);
const track = { id: 7, title: 't', artist: 'a', bpm: 120, stepsPerBeat: 1, beats, downbeats, hookStart: 8.5, duration: 30, energy: 0.6 } as unknown as Track;

describe('extended mix', () => {
  it('loops an 8-bar phrase starting on the hook downbeat', () => {
    const lp = chooseLoop(track, 30, 60)!;
    expect(lp.start).toBe(8.5);
    expect(lp.end).toBe(24.5);
    expect(lp.repeats).toBe(2); // 30 s + 2 × 16 s ≈ 62 s
  });

  it('keeps the beat grid regular across the loop', () => {
    const { track: x, loop } = extendTrack(track, 30, 60);
    expect(loop).not.toBeNull();
    expect(x.duration).toBeCloseTo(62);
    const gaps = x.beats.slice(1).map((b, i) => b - x.beats[i]);
    for (const g of gaps) expect(g).toBeCloseTo(0.5);
    expect(x.downbeats.length).toBe(downbeats.length + 2 * 8);
  });

  it('maps virtual time back to the preview', () => {
    const lp = { start: 8.5, end: 24.5, repeats: 2 };
    expect(toBufferTime(5, lp)).toBe(5);
    expect(toBufferTime(26.5, lp)).toBeCloseTo(10.5); // first repeat
    expect(toBufferTime(44.5, lp)).toBeCloseTo(12.5); // second repeat
    expect(toBufferTime(58, lp)).toBeCloseTo(26); // tail
  });

  it('gives tracks different lengths between 40 s and 1 min 30', () => {
    const lens = new Set(Array.from({ length: 30 }, (_, i) => targetLength({ id: 1000 + i * 7919, energy: 0.5 })));
    expect(lens.size).toBeGreaterThan(3);
    for (const l of lens) expect(l >= 40 && l <= 90).toBe(true);
  });

  it('leaves short or irregular tracks alone', () => {
    expect(extendTrack({ ...track, downbeats: [1, 3] }, 30, 60).loop).toBeNull();
    expect(chooseLoop(track, 30, 32)).toBeNull();
  });
});
