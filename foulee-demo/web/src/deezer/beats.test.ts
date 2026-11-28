import { describe, expect, it } from 'vitest';
import { analyseSamples, foldTempo } from './beats';

const SR = 11025;

/** Deterministic noise. */
function rng(seed: number) {
  let s = seed >>> 0;
  return () => {
    s = (s * 1664525 + 1013904223) >>> 0;
    return s / 2 ** 32 - 0.5;
  };
}

interface ClickOpts {
  bpm: number;
  offset?: number; // first beat (s)
  duration?: number;
  /** extra amplitude between these times (the "hook"). */
  loud?: [number, number];
  /** add a hi-hat on every off-beat */
  offbeats?: boolean;
  noise?: number;
  seed?: number;
  /** beat index of the first downbeat (0..3) */
  firstDownbeat?: number;
}

/** Synthetic drum loop: kick (decaying 60 Hz + click) on each beat, louder on downbeats, optional off-beat hats. */
function clickTrack(o: ClickOpts): { x: Float32Array; beats: number[]; downbeats: number[] } {
  const dur = o.duration ?? 30;
  const x = new Float32Array(Math.round(dur * SR));
  const rand = rng(o.seed ?? 1);
  const noise = o.noise ?? 0.01;
  for (let i = 0; i < x.length; i++) x[i] = noise * rand();
  const period = 60 / o.bpm;
  const beats: number[] = [];
  const downbeats: number[] = [];
  const fd = o.firstDownbeat ?? 0;
  const hit = (t: number, amp: number, freq: number, decay: number, noisy: number) => {
    const s0 = Math.round(t * SR);
    const len = Math.round(0.12 * SR);
    for (let j = 0; j < len && s0 + j < x.length; j++) {
      const tt = j / SR;
      const env = Math.exp(-tt / decay);
      x[s0 + j] += amp * env * (Math.sin(2 * Math.PI * freq * tt) + noisy * rand());
    }
  };
  let k = 0;
  for (let t = o.offset ?? 0.25; t < dur - 0.05; t += period, k++) {
    const isDown = (k - fd) % 4 === 0;
    const loud = o.loud && t >= o.loud[0] && t < o.loud[1] ? 1.8 : 1;
    hit(t, (isDown ? 0.8 : 0.45) * loud, 60, 0.05, 0.3);
    if (o.offbeats) hit(t + period / 2, 0.12 * loud, 6000, 0.01, 2);
    beats.push(t);
    if (isDown) downbeats.push(t);
  }
  return { x, beats, downbeats };
}

function maxBeatError(found: number[], truth: number[]): number {
  let worst = 0;
  for (const b of found) {
    let d = Infinity;
    for (const t of truth) d = Math.min(d, Math.abs(t - b));
    worst = Math.max(worst, d);
  }
  return worst;
}

describe('foldTempo', () => {
  it('maps raw tempos into the app ranges like analyse.py', () => {
    expect(foldTempo(170)).toEqual({ bpm: 85, stepsPerBeat: 2 });
    expect(foldTempo(90)).toEqual({ bpm: 90, stepsPerBeat: 2 });
    expect(foldTempo(128)).toEqual({ bpm: 128, stepsPerBeat: 1 });
    expect(foldTempo(64)).toEqual({ bpm: 128, stepsPerBeat: 1 });
  });
});

describe('analyseSamples on synthetic click tracks', () => {
  it('90 BPM half-time: tempo, beat grid, downbeats', () => {
    const { x, beats, downbeats } = clickTrack({ bpm: 90, offset: 0.31, offbeats: true });
    const r = analyseSamples(x, SR);
    expect(r.ok).toBe(true);
    expect(r.stepsPerBeat).toBe(2);
    expect(Math.abs(r.bpm - 90)).toBeLessThan(0.5);
    expect(maxBeatError(r.beats, beats)).toBeLessThan(0.015);
    expect(maxBeatError(r.downbeats, downbeats)).toBeLessThan(0.015);
    expect(r.downbeats).toContain(r.hookStart);
    expect(r.confidence).toBeGreaterThan(0.8);
  });

  it('a 172 BPM loop folds to 86 BPM half-time on the accented beats', () => {
    // every other beat is louder → the half-time grid must sit on the loud ones
    const { x } = clickTrack({ bpm: 172, offset: 0.2, firstDownbeat: 0 });
    const r = analyseSamples(x, SR);
    expect(r.ok).toBe(true);
    expect(r.stepsPerBeat).toBe(2);
    expect(Math.abs(r.bpm - 86)).toBeLessThan(0.6);
    expect(Math.abs(r.beats[0] - 0.2) % (60 / 86)).toBeLessThan(0.02);
  });

  it('128 BPM stays full-time (1 step per beat)', () => {
    const { x, beats } = clickTrack({ bpm: 128, offset: 0.12, offbeats: true });
    const r = analyseSamples(x, SR);
    expect(r.ok).toBe(true);
    expect(r.stepsPerBeat).toBe(1);
    expect(Math.abs(r.bpm - 128)).toBeLessThan(0.6);
    expect(maxBeatError(r.beats, beats)).toBeLessThan(0.015);
  });

  it('downbeat phase follows the accent when the bar starts on beat 3', () => {
    const { x, downbeats } = clickTrack({ bpm: 80, offset: 0.4, firstDownbeat: 2 });
    const r = analyseSamples(x, SR);
    expect(Math.abs(r.bpm - 80)).toBeLessThan(0.5);
    expect(maxBeatError(r.downbeats, downbeats)).toBeLessThan(0.015);
  });

  it('hookStart is the downbeat that starts the loud section', () => {
    const { x, downbeats } = clickTrack({ bpm: 95, offset: 0.3, loud: [14, 30] });
    const r = analyseSamples(x, SR);
    const firstLoud = downbeats.find((d) => d >= 14)!;
    expect(Math.abs(r.hookStart - firstLoud)).toBeLessThan(0.02);
    expect(r.hookStart).toBeGreaterThanOrEqual(3);
    expect(r.hookStart + (4 * 4 * 60) / r.bpm).toBeLessThanOrEqual(r.duration + 0.06);
  });

  it('beats are strictly increasing inside the clip and bpm agrees with the median interval', () => {
    const { x } = clickTrack({ bpm: 76, offset: 0.05, offbeats: true, noise: 0.03, seed: 7 });
    const r = analyseSamples(x, SR);
    for (let i = 1; i < r.beats.length; i++) expect(r.beats[i]).toBeGreaterThan(r.beats[i - 1]);
    expect(r.beats[0]).toBeGreaterThanOrEqual(0);
    expect(r.beats[r.beats.length - 1]).toBeLessThan(r.duration);
    const ioi = r.beats.slice(1).map((b, i) => b - r.beats[i]).sort((a, b) => a - b);
    const med = ioi[Math.floor(ioi.length / 2)];
    expect(Math.abs(60 / med - r.bpm) / r.bpm).toBeLessThan(0.02);
    expect(r.calm).toBe(r.stepsPerBeat === 2 && r.bpm <= 82 && r.energy < 0.35);
  });

  it('rejects silence and too-short clips', () => {
    expect(analyseSamples(new Float32Array(SR * 20), SR).ok).toBe(false);
    expect(analyseSamples(new Float32Array(SR * 3), SR).reason).toMatch(/short/);
  });
});
