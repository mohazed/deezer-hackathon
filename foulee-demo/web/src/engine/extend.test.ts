import { describe, expect, it } from 'vitest';
import { baseLength, chooseLoop, extendTrack, hypeScore, targetLength, toBufferTime, MAX_LENGTH, MAX_REPEATS, MIN_LENGTH } from './extend';
import type { Track } from './types';

// 30 s preview at 120 BPM: a beat every 0.5 s, a bar (downbeat) every 2 s
const beats = Array.from({ length: 58 }, (_, i) => 0.5 + i * 0.5);
const downbeats = beats.filter((_, i) => i % 4 === 0);
const track = { id: 7, title: 't', artist: 'a', bpm: 120, stepsPerBeat: 1, beats, downbeats, hookStart: 8.5, duration: 30, energy: 0.6 } as unknown as Track;

describe('previews never loop', () => {
  it('MAX_REPEATS is 0: an audible preview plays once, whatever the target length', () => {
    expect(MAX_REPEATS).toBe(0);
    for (const target of [36, 45, 60, 80, 110, 900]) {
      expect(chooseLoop(track, 30, target)).toBeNull();
      const { track: x, loop } = extendTrack(track, 30, target);
      expect(loop).toBeNull();
      expect(x.duration).toBe(30);
      expect(x.beats).toEqual(track.beats);
    }
  });
});

// The loop machinery only serves the muted preview that keeps time under a full Deezer song (explicit maxRepeats).
describe('extended mix (silent clock under full songs)', () => {
  it('loops an 8-bar phrase starting on the hook downbeat', () => {
    const lp = chooseLoop(track, 30, 60, 1)!;
    expect(lp.start).toBe(8.5);
    expect(lp.end).toBe(24.5);
    expect(lp.repeats).toBe(1); // 30 s + 16 s ≈ 46 s
  });

  it('keeps the beat grid regular across the loop', () => {
    const { track: x, loop } = extendTrack(track, 30, 60, 1);
    expect(loop).not.toBeNull();
    expect(x.duration).toBeCloseTo(46);
    const gaps = x.beats.slice(1).map((b, i) => b - x.beats[i]);
    for (const g of gaps) expect(g).toBeCloseTo(0.5);
    expect(x.downbeats.length).toBe(downbeats.length + 8);
  });

  it('maps virtual time back to the preview', () => {
    const lp = { start: 8.5, end: 24.5, repeats: 2 };
    expect(toBufferTime(5, lp)).toBe(5);
    expect(toBufferTime(26.5, lp)).toBeCloseTo(10.5); // first repeat
    expect(toBufferTime(44.5, lp)).toBeCloseTo(12.5); // second repeat
    expect(toBufferTime(58, lp)).toBeCloseTo(26); // tail
  });

  it('gives tracks different lengths within bounds', () => {
    const lens = new Set(Array.from({ length: 30 }, (_, i) => targetLength({ id: 1000 + i * 7919, energy: 0.3 + (i % 7) * 0.1 })));
    expect(lens.size).toBeGreaterThan(8);
    for (const l of lens) expect(l >= MIN_LENGTH && l <= MAX_LENGTH).toBe(true);
  });

  it('is deterministic per track without a rand', () => {
    expect(targetLength({ id: 42, energy: 0.8 })).toBe(targetLength({ id: 42, energy: 0.8 }));
  });

  const mid = () => 0.5; // no jitter
  it('length follows the hype: bangers long, mid tracks medium, weak tracks short', () => {
    const banger = targetLength({ id: 1, energy: 0.95, hookStart: 8, moods: ['energie'] }, { rand: mid });
    const midT = targetLength({ id: 2, energy: 0.6 }, { rand: mid });
    const weak = targetLength({ id: 3, energy: 0.2, calm: true }, { rand: mid });
    expect(banger).toBeGreaterThanOrEqual(75);
    expect(banger).toBeLessThanOrEqual(110);
    expect(midT).toBeGreaterThanOrEqual(50);
    expect(midT).toBeLessThanOrEqual(70);
    expect(weak).toBe(MIN_LENGTH); // weak previews play once, unlooped
    expect(baseLength(0)).toBe(35);
    expect(baseLength(1)).toBe(110);
    expect(hypeScore({ energy: 0.5, calm: true })).toBeLessThan(hypeScore({ energy: 0.5, hookStart: 9, moods: ['motivation'] }));
  });

  it('efforts keep hype tracks longer and cut weak ones', () => {
    const hype = { id: 5, energy: 0.85 };
    const weak = { id: 6, energy: 0.3 };
    expect(targetLength(hype, { phase: 'effort', rand: mid })).toBeGreaterThan(targetLength(hype, { rand: mid }));
    expect(targetLength(weak, { phase: 'effort', rand: mid })).toBeLessThanOrEqual(targetLength(weak, { rand: mid }));
  });

  it('recovery gives calmer medium lengths', () => {
    const banger = targetLength({ id: 7, energy: 1 }, { phase: 'recup', rand: mid });
    const weak = targetLength({ id: 8, energy: 0.1 }, { phase: 'recup', rand: mid });
    expect(banger).toBeLessThanOrEqual(70);
    expect(weak).toBe(MIN_LENGTH);
    expect(banger).toBeGreaterThan(weak);
  });

  it('the strongest tracks play longer near the end of the session', () => {
    const t = { id: 9, energy: 0.9 };
    expect(targetLength(t, { progress: 1, rand: mid })).toBeGreaterThan(targetLength(t, { progress: 0.2, rand: mid }));
    const meh = { id: 10, energy: 0.5 };
    expect(targetLength(meh, { progress: 1, rand: mid })).toBe(targetLength(meh, { progress: 0.2, rand: mid }));
  });

  it('jitter makes the same track vary (never periodic)', () => {
    const t = { id: 11, energy: 0.7 };
    const lo = targetLength(t, { rand: () => 0 });
    const hi = targetLength(t, { rand: () => 0.999 });
    expect(hi - lo).toBeGreaterThanOrEqual(10);
  });

  it('loops stay on downbeats for every target length', () => {
    for (const target of [36, 45, 60, 80, 110]) {
      const lp = chooseLoop(track, 30, target, 1);
      if (!lp) continue;
      expect(downbeats).toContain(lp.start);
      expect(downbeats).toContain(lp.end);
      expect(lp.repeats).toBeLessThanOrEqual(1);
      const { track: x } = extendTrack(track, 30, target, 1);
      expect(x.duration).toBeLessThanOrEqual(30 + 16 + 0.01); // never more than one extra phrase
    }
  });

  it('leaves short or irregular tracks alone', () => {
    expect(extendTrack({ ...track, downbeats: [1, 3] }, 30, 60, 1).loop).toBeNull();
    expect(chooseLoop(track, 30, 32, 1)).toBeNull();
  });
});

describe('full songs (Deezer SDK)', () => {
  it('holds a song 30 s to 1:30, longer for bangers', async () => {
    const { fullTrackLength, FULL_MIN, FULL_MAX } = await import('./extend');
    const mid = () => 0.5;
    const banger = fullTrackLength({ id: 1, energy: 0.95, moods: ['energie'] }, { rand: mid });
    const weak = fullTrackLength({ id: 2, energy: 0.2, calm: true }, { rand: mid });
    expect(banger).toBeGreaterThan(weak);
    for (let i = 0; i < 50; i++) {
      const l = fullTrackLength({ id: 100 + i, energy: (i % 10) / 10 });
      expect(l).toBeGreaterThanOrEqual(FULL_MIN);
      expect(l).toBeLessThanOrEqual(FULL_MAX);
    }
  });
});
