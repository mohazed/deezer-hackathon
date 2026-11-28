// Dev fallback catalog: drum/bass loops synthesized in the browser with
// OfflineAudioContext, used until web/public/catalog.json + mp3s exist.
import type { Track } from './types';

export interface DecodedTrack {
  track: Track;
  buffer: AudioBuffer;
}

const SR = 44100;
const LEN = 30;
const FIRST_BEAT = 0.2;

interface Spec {
  bpm: number;
  title: string;
  root: number; // Hz
  variant: 0 | 1;
  energy: number;
  calm?: boolean;
  /** 1 = full-time track (pace = bpm) */
  spb?: 1 | 2;
}

// Two loops per tempo range so "steady" transitions have a same-tempo partner, plus one calm loop.
const SPECS: Spec[] = [
  { bpm: 72, title: 'Souffle', root: 55, variant: 0, energy: 0.08, calm: true },
  { bpm: 73, title: 'Pavé Lent', root: 49, variant: 1, energy: 0.35 },
  { bpm: 78, title: 'Quai Nord', root: 46.25, variant: 0, energy: 0.45 },
  { bpm: 79, title: 'Brume', root: 61.74, variant: 1, energy: 0.4 },
  { bpm: 84, title: 'Bitume', root: 55, variant: 1, energy: 0.55 },
  { bpm: 86, title: 'Canal', root: 41.2, variant: 0, energy: 0.6 },
  { bpm: 88, title: 'Rive Gauche', root: 51.91, variant: 1, energy: 0.7 },
  { bpm: 89, title: 'Pont Neuf', root: 58.27, variant: 0, energy: 0.85 },
  { bpm: 93, title: 'Faubourg', root: 43.65, variant: 0, energy: 0.75 },
  { bpm: 94, title: 'Montée', root: 65.41, variant: 1, energy: 0.9 },
  { bpm: 98, title: 'Dernier Km', root: 49, variant: 0, energy: 0.95 },
  { bpm: 97, title: 'Ligne Droite', root: 55, variant: 1, energy: 0.8 },
  { bpm: 172, title: 'Full Time', root: 55, variant: 0, energy: 0.75, spb: 1 },
];

function coverFor(spec: Spec): string {
  const hue = Math.round(((Math.min(spec.bpm, 100) - 70) / 30) * 280);
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="250" height="250" viewBox="0 0 250 250">
<rect width="250" height="250" fill="hsl(${hue},70%,${spec.calm ? 70 : 45}%)"/>
<circle cx="125" cy="110" r="70" fill="none" stroke="white" stroke-width="10" opacity="0.6"/>
<text x="125" y="125" font-family="sans-serif" font-size="48" font-weight="700" fill="white" text-anchor="middle">${spec.bpm}</text>
<text x="125" y="215" font-family="sans-serif" font-size="22" fill="white" text-anchor="middle">${spec.calm ? 'CALM' : 'DEV LOOP'}</text>
</svg>`;
  return 'data:image/svg+xml;utf8,' + encodeURIComponent(svg);
}

let noise: AudioBuffer | null = null;
function noiseBuffer(): AudioBuffer {
  if (noise) return noise;
  noise = new AudioBuffer({ length: SR, sampleRate: SR, numberOfChannels: 1 });
  const d = noise.getChannelData(0);
  for (let i = 0; i < d.length; i++) d[i] = Math.random() * 2 - 1;
  return noise;
}

function env(ctx: BaseAudioContext, dest: AudioNode, t: number, peak: number, decay: number, attack = 0.002): GainNode {
  const g = ctx.createGain();
  g.gain.setValueAtTime(0.0001, t);
  g.gain.exponentialRampToValueAtTime(peak, t + attack);
  g.gain.exponentialRampToValueAtTime(0.0001, t + attack + decay);
  g.connect(dest);
  return g;
}

function kick(ctx: BaseAudioContext, out: AudioNode, t: number, vel: number) {
  const o = ctx.createOscillator();
  o.frequency.setValueAtTime(150, t);
  o.frequency.exponentialRampToValueAtTime(45, t + 0.12);
  o.connect(env(ctx, out, t, vel, 0.35));
  o.start(t);
  o.stop(t + 0.4);
}

function noiseHit(ctx: BaseAudioContext, out: AudioNode, t: number, vel: number, decay: number, type: BiquadFilterType, freq: number) {
  const s = ctx.createBufferSource();
  s.buffer = noiseBuffer();
  const f = ctx.createBiquadFilter();
  f.type = type;
  f.frequency.value = freq;
  s.connect(f);
  f.connect(env(ctx, out, t, vel, decay));
  s.start(t, Math.random() * 0.5);
  s.stop(t + decay + 0.05);
}

function snare(ctx: BaseAudioContext, out: AudioNode, t: number, vel: number) {
  noiseHit(ctx, out, t, vel * 0.7, 0.18, 'highpass', 1200);
  const o = ctx.createOscillator();
  o.type = 'triangle';
  o.frequency.setValueAtTime(190, t);
  o.connect(env(ctx, out, t, vel * 0.4, 0.08));
  o.start(t);
  o.stop(t + 0.12);
}

function bassNote(ctx: BaseAudioContext, out: AudioNode, t: number, freq: number, dur: number, vel: number) {
  const o = ctx.createOscillator();
  o.type = 'sawtooth';
  o.frequency.value = freq;
  const f = ctx.createBiquadFilter();
  f.type = 'lowpass';
  f.frequency.value = 380;
  o.connect(f);
  f.connect(env(ctx, out, t, vel, dur, 0.01));
  o.start(t);
  o.stop(t + dur + 0.05);
}

function pad(ctx: BaseAudioContext, out: AudioNode, t: number, freqs: number[], dur: number, vel: number) {
  for (const fr of freqs) {
    const o = ctx.createOscillator();
    o.type = 'sine';
    o.frequency.value = fr;
    const g = ctx.createGain();
    g.gain.setValueAtTime(0.0001, t);
    g.gain.linearRampToValueAtTime(vel, t + dur * 0.3);
    g.gain.linearRampToValueAtTime(0.0001, t + dur);
    o.connect(g);
    g.connect(out);
    o.start(t);
    o.stop(t + dur + 0.05);
  }
}

async function renderSpec(spec: Spec, id: number): Promise<DecodedTrack> {
  const ctx = new OfflineAudioContext(1, SR * LEN, SR);
  const master = ctx.createGain();
  master.gain.value = 0.5;
  master.connect(ctx.destination);

  const p = 60 / spec.bpm;
  const beats: number[] = [];
  for (let t = FIRST_BEAT; t < LEN - 0.05; t += p) beats.push(+t.toFixed(4));
  const downbeats = beats.filter((_, i) => i % 4 === 0);
  const hookStart = downbeats.find((d) => d >= 12) ?? downbeats[Math.floor(downbeats.length / 2)];
  const bassPattern = spec.variant === 0 ? [1, 1, 1.5, 1.335] : [1, 1.19, 1.5, 1.19];

  beats.forEach((t, i) => {
    const inBar = i % 4;
    const hook = t >= hookStart - 0.01;
    if (spec.calm) {
      if (inBar === 0) {
        kick(ctx, master, t, 0.5);
        pad(ctx, master, t, [spec.root * 4, spec.root * 5, spec.root * 6], p * 4, 0.05);
      }
      noiseHit(ctx, master, t + p / 2, 0.05, 0.08, 'highpass', 6000);
      if (inBar === 2) noiseHit(ctx, master, t, 0.12, 0.05, 'bandpass', 2500); // rim
      return;
    }
    // kick on 1 and 3 (+ "and of 3" in variant 1)
    if (inBar === 0 || inBar === 2) kick(ctx, master, t, 1);
    if (spec.variant === 1 && inBar === 2) kick(ctx, master, t + p / 2, 0.7);
    // snare on 2 and 4 (extra clap layer in the hook)
    if (inBar === 1 || inBar === 3) {
      snare(ctx, master, t, 0.8);
      if (hook) noiseHit(ctx, master, t + 0.012, 0.5, 0.12, 'bandpass', 1500);
    }
    // hats on 8ths, open hat on off-beats in the hook
    noiseHit(ctx, master, t, 0.18, 0.04, 'highpass', 7000);
    noiseHit(ctx, master, t + p / 2, hook ? 0.3 : 0.12, hook ? 0.15 : 0.04, 'highpass', 7000);
    // bass
    bassNote(ctx, master, t, spec.root * bassPattern[inBar], p * 0.8, hook ? 0.55 : 0.4);
    if (hook) pad(ctx, master, t, [spec.root * 8 * bassPattern[inBar]], p * 0.9, 0.03);
  });

  const buffer = await ctx.startRendering();
  // normalise to ~0.8 peak
  const d = buffer.getChannelData(0);
  let peak = 0;
  for (let i = 0; i < d.length; i++) peak = Math.max(peak, Math.abs(d[i]));
  if (peak > 0) {
    const k = 0.8 / peak;
    for (let i = 0; i < d.length; i++) d[i] *= k;
  }

  const track: Track = {
    id: id,
    title: `${spec.title}${spec.calm ? ' (calm)' : ''}`,
    artist: 'Foulée Dev Loops',
    cover: coverFor(spec),
    file: '',
    duration: LEN,
    bpm: spec.bpm,
    beats,
    downbeats,
    hookStart,
    energy: spec.energy,
    calm: !!spec.calm,
    stepsPerBeat: spec.spb ?? 2,
  };
  return { track, buffer };
}

/** Synthesize the dev catalog (~13 × 30 s mono). Takes ~1 s. */
export async function buildDevCatalog(): Promise<DecodedTrack[]> {
  return Promise.all(SPECS.map((s, i) => renderSpec(s, 900000 + i)));
}
