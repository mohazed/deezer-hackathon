// "Walkman" transition FX, all synthesized in Web Audio (no assets).
// The outgoing music skips like a cassette walkman: stutters → wow & flutter →
// tape slow-down (or speed-up + rewind chirp), over a mechanical clack/whir/hiss layer.
// This is the ONLY place the engine alters the playing audio (explicit user request).

export interface WalkmanConfig {
  /** number of stutter repeats (2–4) */
  STUTTERS: number;
  /** stutter grain length (s), 0.08–0.15 */
  GRAIN: number;
  /** silence between grains (s) — tape dropout */
  GRAIN_GAP: number;
  /** share of the post-stutter time spent wobbling before the ramp (0–1) */
  WOBBLE_SHARE: number;
  WOW_HZ: number;
  /** playbackRate wobble depth (0.03–0.06 = ±3–6 %) */
  WOW_DEPTH: number;
  FLUTTER_HZ: number;
  FLUTTER_DEPTH: number;
  /** final playbackRate when slowing */
  SLOW_RATE: number;
  /** final playbackRate when speeding */
  FAST_RATE: number;
  /** rewind chirp length at the end of a speed-up (s) */
  CHIRP: number;
  /** level of the tape layer */
  FX_LEVEL: number;
  /** level of clacks / motor / hiss */
  MECH_LEVEL: number;
}

export type WalkmanDir = 'slow' | 'fast';

export interface WalkmanPlan {
  start: number;
  end: number;
  /** stutter grains: context time, buffer offset, duration, rate */
  grains: { at: number; offset: number; dur: number; rate: number }[];
  stutterEnd: number;
  wobbleEnd: number;
  /** buffer offset where the tape source resumes after the stutters */
  tapeOffset: number;
  finalRate: number;
}

/**
 * Pure timing plan (unit-tested). `pos` = outgoing track time at `start`;
 * `bufferDur` = outgoing buffer length.
 */
export function planWalkman(
  start: number,
  end: number,
  pos: number,
  dir: WalkmanDir,
  cfg: WalkmanConfig,
  bufferDur: number,
): WalkmanPlan {
  const total = Math.max(0.3, end - start);
  const n = Math.max(0, Math.round(cfg.STUTTERS));
  const step = cfg.GRAIN + cfg.GRAIN_GAP;
  // stutters take at most 40 % of the effect
  const stutterLen = Math.min(n * step, total * 0.4);
  const k = n > 0 ? stutterLen / (n * step) : 1;
  const grainDur = cfg.GRAIN * k;
  const grainOffset = Math.max(0, Math.min(pos, bufferDur - grainDur - 0.05));
  const jitter = [1, 0.97, 1.025, 0.985];
  const grains = Array.from({ length: n }, (_, i) => ({
    at: start + i * step * k,
    offset: grainOffset,
    dur: grainDur,
    rate: jitter[i % jitter.length],
  }));
  const stutterEnd = start + stutterLen;
  const rest = end - stutterEnd;
  const wobbleEnd = stutterEnd + rest * Math.min(1, Math.max(0, cfg.WOBBLE_SHARE));
  const tapeOffset = Math.max(0, Math.min(grainOffset + grainDur, bufferDur - 0.1));
  return {
    start,
    end,
    grains,
    stutterEnd,
    wobbleEnd,
    tapeOffset,
    finalRate: dir === 'slow' ? cfg.SLOW_RATE : cfg.FAST_RATE,
  };
}

const noiseCache = new WeakMap<BaseAudioContext, AudioBuffer>();
function noise(ctx: BaseAudioContext): AudioBuffer {
  let b = noiseCache.get(ctx);
  if (!b) {
    b = ctx.createBuffer(1, ctx.sampleRate * 2, ctx.sampleRate);
    const d = b.getChannelData(0);
    for (let i = 0; i < d.length; i++) d[i] = Math.random() * 2 - 1;
    noiseCache.set(ctx, b);
  }
  return b;
}

/** Short mechanical "clack" (cassette button). */
export function clack(ctx: BaseAudioContext, dest: AudioNode, at: number, level: number) {
  const n = ctx.createBufferSource();
  n.buffer = noise(ctx);
  const bp = ctx.createBiquadFilter();
  bp.type = 'bandpass';
  bp.frequency.value = 1900;
  bp.Q.value = 1.8;
  const g = ctx.createGain();
  g.gain.setValueAtTime(0.0001, at);
  g.gain.exponentialRampToValueAtTime(level, at + 0.002);
  g.gain.exponentialRampToValueAtTime(0.0001, at + 0.035);
  n.connect(bp).connect(g).connect(dest);
  n.start(at, Math.random());
  n.stop(at + 0.05);

  const o = ctx.createOscillator();
  o.frequency.setValueAtTime(140, at);
  o.frequency.exponentialRampToValueAtTime(60, at + 0.04);
  const og = ctx.createGain();
  og.gain.setValueAtTime(0.0001, at);
  og.gain.exponentialRampToValueAtTime(level * 0.8, at + 0.003);
  og.gain.exponentialRampToValueAtTime(0.0001, at + 0.06);
  o.connect(og).connect(dest);
  o.start(at);
  o.stop(at + 0.08);
}

/** Reversed copy of [from, to) of a buffer, for the rewind chirp. */
function reversedSlice(ctx: BaseAudioContext, src: AudioBuffer, from: number, to: number): AudioBuffer {
  const sr = src.sampleRate;
  const a = Math.max(0, Math.floor(from * sr));
  const b = Math.min(src.length, Math.floor(to * sr));
  const len = Math.max(1, b - a);
  const out = ctx.createBuffer(src.numberOfChannels, len, sr);
  for (let c = 0; c < src.numberOfChannels; c++) {
    const s = src.getChannelData(c);
    const d = out.getChannelData(c);
    for (let i = 0; i < len; i++) d[i] = s[b - 1 - i];
  }
  return out;
}

/**
 * Schedule the whole effect between plan.start and plan.end on `dest`.
 * The caller silences the original outgoing source at plan.start and starts the
 * incoming track at plan.end.
 */
export function scheduleWalkman(
  ctx: BaseAudioContext,
  dest: AudioNode,
  buffer: AudioBuffer,
  plan: WalkmanPlan,
  dir: WalkmanDir,
  cfg: WalkmanConfig,
) {
  const { start, end } = plan;
  const out = ctx.createGain();
  out.gain.value = cfg.FX_LEVEL;
  out.connect(dest);

  // ---- 1. stutters: the same grain repeated, with tiny dropouts
  for (const g of plan.grains) {
    const s = ctx.createBufferSource();
    s.buffer = buffer;
    s.playbackRate.value = g.rate;
    const env = ctx.createGain();
    env.gain.setValueAtTime(0, g.at);
    env.gain.linearRampToValueAtTime(1, g.at + 0.004);
    env.gain.setValueAtTime(1, g.at + g.dur - 0.008);
    env.gain.linearRampToValueAtTime(0, g.at + g.dur);
    s.connect(env).connect(out);
    s.start(g.at, g.offset, g.dur + 0.01);
  }

  // ---- 2+3. tape: wow & flutter, then slow-down / speed-up
  const tape = ctx.createBufferSource();
  tape.buffer = buffer;
  const lp = ctx.createBiquadFilter();
  lp.type = 'lowpass';
  lp.frequency.setValueAtTime(14000, plan.stutterEnd);
  const tg = ctx.createGain();
  tg.gain.setValueAtTime(0, plan.stutterEnd);
  tg.gain.linearRampToValueAtTime(1, plan.stutterEnd + 0.01);
  tape.connect(lp).connect(tg).connect(out);

  tape.playbackRate.setValueAtTime(1, plan.stutterEnd);
  tape.playbackRate.setValueAtTime(1, plan.wobbleEnd);
  const chirpLen = dir === 'fast' ? Math.min(cfg.CHIRP, (end - plan.wobbleEnd) * 0.6) : 0;
  const rampEnd = end - chirpLen;
  tape.playbackRate.exponentialRampToValueAtTime(plan.finalRate, Math.max(plan.wobbleEnd + 0.05, rampEnd));
  if (dir === 'slow') {
    lp.frequency.setValueAtTime(14000, plan.wobbleEnd);
    lp.frequency.exponentialRampToValueAtTime(700, end);
    tg.gain.setValueAtTime(1, plan.wobbleEnd);
    tg.gain.linearRampToValueAtTime(0.5, end - 0.03);
    tg.gain.linearRampToValueAtTime(0, end);
  } else {
    tg.gain.setValueAtTime(1, rampEnd - 0.03);
    tg.gain.linearRampToValueAtTime(0, rampEnd);
  }
  tape.start(plan.stutterEnd, plan.tapeOffset);
  tape.stop(end + 0.02);

  // wow + flutter LFOs added onto playbackRate
  for (const [hz, depth] of [
    [cfg.WOW_HZ, cfg.WOW_DEPTH],
    [cfg.FLUTTER_HZ, cfg.FLUTTER_DEPTH],
  ] as const) {
    const lfo = ctx.createOscillator();
    lfo.frequency.value = hz;
    const d = ctx.createGain();
    d.gain.value = depth;
    lfo.connect(d).connect(tape.playbackRate);
    lfo.start(plan.stutterEnd);
    lfo.stop(end + 0.02);
  }

  // rewind chirp (speed-up): a reversed slice played very fast through a band-pass
  if (dir === 'fast' && chirpLen > 0.05) {
    const sliceFrom = Math.max(0, plan.tapeOffset - 1.5);
    const rev = reversedSlice(ctx, buffer, sliceFrom, plan.tapeOffset + 0.5);
    const c = ctx.createBufferSource();
    c.buffer = rev;
    c.playbackRate.setValueAtTime(2.5, rampEnd);
    c.playbackRate.exponentialRampToValueAtTime(4.5, end);
    const bp = ctx.createBiquadFilter();
    bp.type = 'bandpass';
    bp.frequency.value = 2200;
    bp.Q.value = 0.7;
    const cg = ctx.createGain();
    cg.gain.setValueAtTime(0, rampEnd);
    cg.gain.linearRampToValueAtTime(0.8, rampEnd + 0.03);
    cg.gain.setValueAtTime(0.8, end - 0.03);
    cg.gain.linearRampToValueAtTime(0, end);
    c.connect(bp).connect(cg).connect(out);
    c.start(rampEnd);
    c.stop(end + 0.02);
  }

  // ---- 4. mechanical layer: clacks, motor whir, hiss
  const mech = ctx.createGain();
  mech.gain.value = cfg.MECH_LEVEL;
  mech.connect(dest);
  clack(ctx, mech, start, 0.9);
  clack(ctx, mech, end - 0.01, 1);

  const motor = ctx.createOscillator();
  motor.type = 'sawtooth';
  motor.frequency.setValueAtTime(95, start);
  motor.frequency.setValueAtTime(95, plan.wobbleEnd);
  motor.frequency.exponentialRampToValueAtTime(dir === 'slow' ? 40 : 260, end);
  const mlp = ctx.createBiquadFilter();
  mlp.type = 'lowpass';
  mlp.frequency.value = 500;
  const mg = ctx.createGain();
  mg.gain.setValueAtTime(0, start);
  mg.gain.linearRampToValueAtTime(0.12, start + 0.08);
  mg.gain.setValueAtTime(0.12, end - 0.05);
  mg.gain.linearRampToValueAtTime(0, end);
  motor.connect(mlp).connect(mg).connect(mech);
  motor.start(start);
  motor.stop(end + 0.02);

  const hiss = ctx.createBufferSource();
  hiss.buffer = noise(ctx);
  hiss.loop = true;
  const hp = ctx.createBiquadFilter();
  hp.type = 'highpass';
  hp.frequency.value = 4500;
  const hg = ctx.createGain();
  hg.gain.setValueAtTime(0, start);
  hg.gain.linearRampToValueAtTime(0.1, start + 0.05);
  hg.gain.setValueAtTime(0.1, end - 0.05);
  hg.gain.linearRampToValueAtTime(0, end);
  hiss.connect(hp).connect(hg).connect(mech);
  hiss.start(start);
  hiss.stop(end + 0.02);

  // free the graph afterwards
  setTimeout(
    () => {
      out.disconnect();
      mech.disconnect();
    },
    (end - ctx.currentTime + 1) * 1000,
  );
}
