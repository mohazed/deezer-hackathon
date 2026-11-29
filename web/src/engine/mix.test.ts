import { describe, expect, it } from 'vitest';
import { planCrossfade, planEndCrossfade, samePace } from './mix';

const cfg = { SAME_PACE_SEC: 5, TEMPO_CHANGE_BARS: 0.5 };

/** beats every 60/bpm s from 0.2 to `to` */
const grid = (bpm: number, to: number) => {
  const out: number[] = [];
  for (let t = 0.2; t < to; t += 60 / bpm) out.push(+t.toFixed(4));
  return out;
};

describe('planCrossfade', () => {
  it('same pace: a 5 s equal-power blend, no rate change at the exact same tempo', () => {
    const bar = (4 * 60) / 86;
    const x = planCrossfade({ outCadence: 172, inCadence: 172, bar, outLeft: 30 }, cfg);
    expect(x.samePace).toBe(true);
    expect(x.fade).toBe(5);
    expect(x.outRate).toBe(1);
  });

  it('same pace with a small tempo gap: the outgoing track is rate-matched', () => {
    const x = planCrossfade({ outCadence: 170, inCadence: 174, bar: 2.8, outLeft: 30 }, cfg);
    expect(x.samePace).toBe(true);
    expect(x.outRate).toBeCloseTo(174 / 170, 6);
    expect(x.fade).toBe(5);
  });

  it('same pace: never longer than the audio left', () => {
    expect(planCrossfade({ outCadence: 172, inCadence: 172, bar: 2.79, outLeft: 3 }, cfg).fade).toBe(3);
  });

  it('tempo change: short half-bar fade, no rate change', () => {
    const x = planCrossfade({ outCadence: 172, inCadence: 150, bar: 2.8, outLeft: 30 }, cfg);
    expect(x.samePace).toBe(false);
    expect(x.fade).toBeCloseTo(1.4, 5);
    expect(x.outRate).toBe(1);
  });

  it('samePace uses a 4 % window', () => {
    expect(samePace(172, 178)).toBe(true);
    expect(samePace(172, 180)).toBe(false);
  });
});

describe('planEndCrossfade: the 5 s blend ends at the end of the outgoing track', () => {
  it('same pace, same tempo: starts on the beat closest to end − 5 s and lasts exactly until the end', () => {
    const bpm = 86;
    const end = 29.9;
    const beats = grid(bpm, end);
    const x = planEndCrossfade({ outCadence: 172, inCadence: 172, bar: (4 * 60) / bpm, end, beats, earliest: 20 }, cfg);
    expect(beats).toContain(x.start);
    expect(Math.abs(x.start - (end - 5))).toBeLessThanOrEqual(60 / bpm / 2 + 1e-6);
    expect(x.start + x.fade).toBeCloseTo(end, 6); // the fade ends with the track
    expect(x.fade).toBeGreaterThan(4.3);
    expect(x.fade).toBeLessThan(5.7);
  });

  it('rate-matched outgoing: the fade still ends when its (faster) audio runs out', () => {
    const end = 30;
    const beats = grid(85, end);
    const x = planEndCrossfade({ outCadence: 170, inCadence: 174, bar: (4 * 60) / 85, end, beats, earliest: 18 }, cfg);
    expect(x.outRate).toBeCloseTo(174 / 170, 6);
    expect(x.start + x.fade * x.outRate).toBeCloseTo(end, 6);
    expect(x.fade).toBeGreaterThan(4.3);
    expect(x.fade).toBeLessThan(5.7);
  });

  it('tempo change: a short blend, still ending at the end of the track', () => {
    const end = 30;
    const bar = (4 * 60) / 86;
    const x = planEndCrossfade({ outCadence: 172, inCadence: 150, bar, end, beats: grid(86, end), earliest: 20 }, cfg);
    expect(x.samePace).toBe(false);
    expect(x.start + x.fade).toBeCloseTo(end, 6);
    expect(x.fade).toBeLessThan(bar);
  });

  it('never starts before `earliest`', () => {
    const x = planEndCrossfade({ outCadence: 172, inCadence: 172, bar: 2.79, end: 30, beats: grid(86, 30), earliest: 27 }, cfg);
    expect(x.start).toBeGreaterThanOrEqual(27);
    expect(x.start + x.fade).toBeCloseTo(30, 6);
  });
});
