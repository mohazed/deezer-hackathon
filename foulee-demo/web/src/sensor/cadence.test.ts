import { describe, expect, it } from 'vitest';
import { CadenceTracker, type CadenceReading } from './cadence';

/** Deterministic PRNG (mulberry32) so the tests never flake. */
function rng(seed: number) {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

interface Sim {
  /** cadence as a function of time (steps/min); 0 = standing still */
  spm: (t: number) => number;
  seconds: number;
  /** amplitude of every other step (phone in one pocket) */
  asym?: number;
  noise?: number;
  /** step timing jitter, fraction of the period */
  jitter?: number;
  /** optional extra signal (glitches) */
  extra?: (t: number) => number;
  seed?: number;
}

/** Simulate a phone at ~60 Hz with jittered timestamps; update the tracker every 250 ms. */
function run(sim: Sim) {
  const rand = rng(sim.seed ?? 1);
  const gauss = () => Math.sqrt(-2 * Math.log(rand() + 1e-12)) * Math.cos(2 * Math.PI * rand());
  // step times
  const steps: { t: number; a: number }[] = [];
  let t = 0.3;
  let k = 0;
  while (t < sim.seconds) {
    const c = sim.spm(t);
    if (c <= 0) {
      t += 0.1;
      continue;
    }
    const p = 60 / c;
    const a = k % 2 === 0 ? 1 : (sim.asym ?? 1);
    steps.push({ t: t + gauss() * (sim.jitter ?? 0.02) * p, a });
    t += p;
    k++;
  }
  // foot impact: sharp positive spike, then a softer negative rebound
  const signal = (tt: number) => {
    let v = 9.81;
    for (const s of steps) {
      const d = tt - s.t;
      if (d < -0.2 || d > 0.4) continue;
      v += s.a * (10 * Math.exp(-((d / 0.04) ** 2)) - 4 * Math.exp(-(((d - 0.12) / 0.06) ** 2)));
    }
    return v + (sim.extra?.(tt) ?? 0) + gauss() * (sim.noise ?? 0.5);
  };
  const tr = new CadenceTracker();
  const readings: { t: number; r: CadenceReading }[] = [];
  let detected = 0;
  let nextUpdate = 0.25;
  for (let ts = 0; ts < sim.seconds; ts += 1 / 60 + (rand() - 0.5) * 0.004) {
    const v = signal(ts);
    // split |a| over 3 axes with a tilted phone; the magnitude is what matters
    if (tr.push(ts, v * 0.3, v * 0.5, v * Math.sqrt(1 - 0.09 - 0.25))) detected++;
    if (ts >= nextUpdate) {
      readings.push({ t: ts, r: tr.update(ts) });
      nextUpdate += 0.25;
    }
  }
  const at = (time: number) => {
    let best = readings[0];
    for (const x of readings) if (x.t <= time) best = x;
    return best.r;
  };
  return { readings, at, detected, steps };
}

describe('CadenceTracker', () => {
  it.each([120, 140, 160, 170, 185, 200])('locks onto a steady %i spm within ±2', (c) => {
    const { at } = run({ spm: () => c, seconds: 12, seed: c });
    const r = at(11.9);
    expect(r.status).toBe('tracking');
    expect(Math.abs((r.spm ?? 0) - c)).toBeLessThan(2);
  });

  it('is not fooled into half cadence by uneven steps (phone in one pocket)', () => {
    const { at } = run({ spm: () => 165, seconds: 12, asym: 0.45, seed: 7 });
    expect(Math.abs((at(11.9).spm ?? 0) - 165)).toBeLessThan(3);
  });

  it('copes with irregular steps (6 % timing jitter)', () => {
    const { at } = run({ spm: () => 172, seconds: 15, jitter: 0.06, seed: 3 });
    expect(Math.abs((at(14.9).spm ?? 0) - 172)).toBeLessThan(3);
  });

  it('stays waiting when the phone lies still', () => {
    const { readings } = run({ spm: () => 0, seconds: 10, noise: 0.05 });
    expect(readings.every((x) => x.r.status === 'waiting' && x.r.spm === null)).toBe(true);
  });

  it('follows a pace change slowly, not instantly', () => {
    const { at } = run({ spm: (t) => (t < 20 ? 150 : 180), seconds: 45, seed: 11 });
    expect(Math.abs((at(19.9).spm ?? 0) - 150)).toBeLessThan(2);
    // 3 s after the change it has not moved yet
    expect(at(23).spm ?? 0).toBeLessThan(153);
    // about 8 s after, roughly half way
    expect(at(28).spm ?? 0).toBeGreaterThan(160);
    expect(at(28).spm ?? 0).toBeLessThan(172);
    // and it settles
    expect(Math.abs((at(44.9).spm ?? 0) - 180)).toBeLessThan(2);
  });

  it('ignores a one-off jolt (phone knocked)', () => {
    const jolt = (t: number) => (t > 10 && t < 10.15 ? 25 : 0);
    const { readings } = run({ spm: () => 168, seconds: 16, extra: jolt, seed: 5 });
    const after = readings.filter((x) => x.t > 8 && x.r.spm !== null);
    for (const x of after) expect(Math.abs((x.r.spm ?? 0) - 168)).toBeLessThan(3);
  });

  it('goes idle when the runner stops and holds the last cadence', () => {
    const { at } = run({ spm: (t) => (t < 12 ? 170 : 0), seconds: 20, noise: 0.05, seed: 9 });
    expect(at(11.9).status).toBe('tracking');
    // a stop shows within ~2 s even with the long window
    expect(at(14.5).status).toBe('idle');
    const r = at(19.9);
    expect(r.status).toBe('idle');
    expect(Math.abs((r.spm ?? 0) - 170)).toBeLessThan(3);
  });

  it('relocks quickly when the runner restarts at a new pace', () => {
    const { at } = run({ spm: (t) => (t < 10 ? 170 : t < 18 ? 0 : 140), seconds: 28, noise: 0.05, seed: 13 });
    expect(at(17.9).status).toBe('idle');
    expect(Math.abs((at(26).spm ?? 0) - 140)).toBeLessThan(3);
  });

  it('step detector counts roughly one event per step', () => {
    const { detected, steps } = run({ spm: () => 170, seconds: 12, seed: 2 });
    expect(Math.abs(detected - steps.length) / steps.length).toBeLessThan(0.1);
  });
});
