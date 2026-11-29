// Loading catalog.json / voice.json + audio, with dev fallbacks.
import { priorityOf } from '../playlist/priority';
import { buildDevCatalog, type DecodedTrack } from './devCatalog';
import type { Track, VoiceLine } from './types';

export type { DecodedTrack };

export interface DecodedVoice {
  line: VoiceLine;
  /** null → speak with speechSynthesis */
  buffer: AudioBuffer | null;
}

export const REQUIRED_LINES = [
  'welcome',
  'countdown_3',
  'countdown_2',
  'countdown_1',
  'countdown_go',
  'sprint_end',
  'recup_start',
  'recup_end',
  'steady',
  'rhythm_warning',
  'back_on_beat',
  'slowing_beat',
  'speeding_beat',
  'pace_up',
  'pace_down',
  'artist_km5',
  'friend_cheer',
] as const;

/** Old ids kept working: each id falls back to its alias's real audio before speech. */
export const VOICE_ALIASES: Record<string, string> = {
  pace_up: 'speeding_beat',
  pace_down: 'slowing_beat',
  speeding_beat: 'pace_up',
  slowing_beat: 'pace_down',
};

const FALLBACK_TEXT: Record<string, { role: VoiceLine['role']; text: string }> = {
  welcome: { role: 'coach', text: "Let's go! I'm locking the beat to your steps." },
  countdown_3: { role: 'countdown', text: 'Three!' },
  countdown_2: { role: 'countdown', text: 'Two!' },
  countdown_1: { role: 'countdown', text: 'One!' },
  countdown_go: { role: 'countdown', text: 'Go!' },
  sprint_end: { role: 'coach', text: "Yeah! That's what I'm talking about. Now breathe." },
  recup_start: { role: 'coach', text: 'Recovery time. Breathe in, shake out those shoulders.' },
  recup_end: { role: 'coach', text: "Alright, let's get back in it!" },
  steady: { role: 'coach', text: "Hold that pace, you're locked in." },
  rhythm_warning: { role: 'coach', text: "You're losing your rhythm... imma slow the beat if you don't bring it back." },
  back_on_beat: { role: 'coach', text: 'There it is! Back on the beat.' },
  slowing_beat: { role: 'coach', text: "Aight, I'm slowing the beat." },
  speeding_beat: { role: 'coach', text: 'Oh, you want it faster? Speeding it up!' },
  pace_up: { role: 'coach', text: 'Oh, you want it faster? Speeding it up!' },
  pace_down: { role: 'coach', text: "Aight, I'm slowing the beat." },
  artist_km5: { role: 'artist', text: "Five K! I'm running with you, don't stop now!" },
  friend_cheer: { role: 'friend', text: "Let's gooo! We're so proud of you!" },
};

const BASE = import.meta.env.BASE_URL ?? '/';
const DECODE_SR = 44100;
let decoder: OfflineAudioContext | null = null;
function getDecoder(): OfflineAudioContext {
  // An OfflineAudioContext decodes without needing a user gesture (no autoplay warnings).
  if (!decoder) decoder = new OfflineAudioContext(2, 1, DECODE_SR);
  return decoder;
}

/** Resolve a public path: absolute URLs and '/x' kept as is, 'x' prefixed with BASE. */
export function publicUrl(path: string): string {
  if (/^(https?:|data:|blob:)/.test(path)) return path;
  if (path.startsWith('/')) return BASE.replace(/\/$/, '') + path;
  return BASE + path;
}

async function fetchJson<T>(path: string): Promise<T | null> {
  try {
    const r = await fetch(publicUrl(path), { cache: 'no-store' });
    if (!r.ok) return null;
    const text = await r.text();
    if (text.trimStart().startsWith('<')) return null; // Vite SPA fallback (index.html)
    return JSON.parse(text) as T;
  } catch {
    return null;
  }
}

export async function decodeUrl(path: string): Promise<AudioBuffer | null> {
  try {
    const r = await fetch(publicUrl(path));
    if (!r.ok) return null;
    const ct = r.headers.get('content-type') ?? '';
    if (ct.includes('text/html')) return null;
    const ab = await r.arrayBuffer();
    return await getDecoder().decodeAudioData(ab);
  } catch {
    return null;
  }
}

async function mapLimit<T, R>(items: T[], limit: number, fn: (t: T) => Promise<R>): Promise<R[]> {
  const out: R[] = new Array(items.length);
  let i = 0;
  const workers = Array.from({ length: Math.min(limit, items.length) }, async () => {
    while (i < items.length) {
      const k = i++;
      out[k] = await fn(items[k]);
    }
  });
  await Promise.all(workers);
  return out;
}

export function sanitizeTrack(t: Track): Track | null {
  if (!t || typeof t.bpm !== 'number' || !t.file) return null;
  let beats = Array.isArray(t.beats) ? t.beats.filter((x) => Number.isFinite(x)) : [];
  if (beats.length < 8) {
    const p = 60 / t.bpm;
    beats = [];
    for (let x = 0.1; x < (t.duration || 30); x += p) beats.push(x);
  }
  const downbeats = Array.isArray(t.downbeats) && t.downbeats.length ? t.downbeats : beats.filter((_, i) => i % 4 === 0);
  return {
    ...t,
    beats,
    downbeats,
    duration: t.duration || 30,
    hookStart: Number.isFinite(t.hookStart) ? t.hookStart : downbeats[Math.floor(downbeats.length / 3)] ?? 0,
    energy: Number.isFinite(t.energy) ? t.energy : 0.5,
    calm: !!t.calm,
    stepsPerBeat: t.stepsPerBeat === 1 ? 1 : 2,
    cover: t.cover ?? '',
    artist: t.artist ?? '',
    priority: t.priority ?? priorityOf(t),
  };
}

export interface CatalogResult {
  tracks: DecodedTrack[];
  source: 'catalog' | 'dev';
  /** number of tracks listed in catalog.json (0 if missing) */
  listed: number;
}

/** Keep only `ids` (in catalog order); falls back to the whole list when fewer than `min` match. */
export function filterTracks<T extends { id: number }>(tracks: T[], ids: number[] | null | undefined, min = 1): T[] {
  if (!ids || !ids.length) return tracks;
  const want = new Set(ids);
  const kept = tracks.filter((t) => want.has(t.id));
  return kept.length >= min ? kept : tracks;
}

/**
 * Loads catalog.json tracks (skipping ids in `have`; only `only` ids when given). Returns null if no catalog.json.
 * `listed` counts the tracks this engine wants (after the `only` filter).
 */
export async function loadRealCatalog(
  have = new Set<number>(),
  only?: number[] | null,
): Promise<{ tracks: DecodedTrack[]; listed: number } | null> {
  const json = await fetchJson<{ tracks?: Track[] }>('catalog.json');
  if (!json?.tracks?.length) return null;
  const all = json.tracks.map(sanitizeTrack).filter((t): t is Track => !!t);
  const listed = filterTracks(all, only);
  const todo = listed.filter((t) => !have.has(t.id));
  const decoded = await mapLimit(todo, 4, async (track) => {
    const buffer = await decodeUrl(track.file);
    return buffer ? { track, buffer } : null;
  });
  return { tracks: decoded.filter((d): d is DecodedTrack => !!d), listed: listed.length };
}

/** Decode arbitrary tracks (e.g. a Deezer playlist imported at runtime). Skips ids in `have` and failed files. */
export async function decodeTracks(tracks: Track[], have = new Set<number>()): Promise<DecodedTrack[]> {
  const todo = tracks.map(sanitizeTrack).filter((t): t is Track => !!t && !have.has(t.id));
  const decoded = await mapLimit(todo, 4, async (track) => {
    const buffer = await decodeUrl(track.file);
    return buffer ? { track, buffer } : null;
  });
  return decoded.filter((d): d is DecodedTrack => !!d);
}

/** `?dev` in the URL forces the synthesized dev catalog (for testing). */
function forceDev(): boolean {
  return typeof location !== 'undefined' && new URLSearchParams(location.search).has('dev');
}

export async function loadCatalog(only?: number[] | null): Promise<CatalogResult> {
  if (forceDev()) return { tracks: await buildDevCatalog(), source: 'dev', listed: -1 };
  const real = await loadRealCatalog(new Set(), only);
  if (real && real.tracks.length >= 1) return { tracks: real.tracks, source: 'catalog', listed: real.listed };
  if (real) console.warn('[foulee] catalog.json present but no audio decoded yet — using dev loops');
  else console.info('[foulee] no catalog.json — using synthesized dev loops');
  return { tracks: await buildDevCatalog(), source: 'dev', listed: real?.listed ?? 0 };
}

function beep(freqs: number[], dur: number): AudioBuffer {
  const len = Math.floor(DECODE_SR * dur);
  const b = new AudioBuffer({ length: len, sampleRate: DECODE_SR, numberOfChannels: 1 });
  const d = b.getChannelData(0);
  const seg = len / freqs.length;
  for (let i = 0; i < len; i++) {
    const f = freqs[Math.min(freqs.length - 1, Math.floor(i / seg))];
    const t = i / DECODE_SR;
    const local = (i % seg) / seg;
    const envv = Math.min(1, local * 40) * Math.pow(1 - local, 1.5);
    d[i] = Math.sin(2 * Math.PI * f * t) * 0.6 * envv;
  }
  return b;
}

export function hasSpeech(): boolean {
  return typeof window !== 'undefined' && 'speechSynthesis' in window;
}

/** Fallback line: countdowns are beeps (beat-accurate), the rest speechSynthesis (or a chirp). */
export function fallbackVoice(id: string): DecodedVoice {
  const meta = FALLBACK_TEXT[id] ?? { role: 'coach' as const, text: id };
  if (id.startsWith('countdown_')) {
    const isGo = id === 'countdown_go';
    const buffer = beep(isGo ? [1320] : [880], isGo ? 0.4 : 0.15);
    return { line: { id, role: meta.role, text: meta.text, file: '', duration: buffer.duration }, buffer };
  }
  if (hasSpeech()) {
    const duration = 0.6 + meta.text.length * 0.055;
    return { line: { id, role: meta.role, text: meta.text, file: '', duration }, buffer: null };
  }
  const buffer = beep([660, 990], 0.4);
  return { line: { id, role: meta.role, text: meta.text, file: '', duration: buffer.duration }, buffer };
}

/** Directory of a voice.json URL ('/audio/coaches/x/voice.json' → '/audio/coaches/x/'). */
function dirOf(url: string): string {
  const i = url.lastIndexOf('/');
  return i >= 0 ? url.slice(0, i + 1) : '';
}

/** A line's file is relative to the public root (like public/voice.json); if that fails, try next to voice.json. */
async function decodeLine(file: string, voiceUrl: string): Promise<AudioBuffer | null> {
  const a = await decodeUrl(file);
  if (a) return a;
  const dir = dirOf(voiceUrl);
  if (!dir || /^(https?:|\/)/.test(file)) return null;
  return decodeUrl(dir + file);
}

/** Text of the loaded voice.json, `lang` ('en' | 'fr') when it says so. */
export interface VoiceResult {
  lines: Map<string, DecodedVoice>;
  source: 'voice' | 'fallback' | 'partial';
  lang?: string;
}

export async function loadVoice(voiceUrl = 'voice.json'): Promise<VoiceResult> {
  const lines = new Map<string, DecodedVoice>();
  const noVoice = typeof location !== 'undefined' && new URLSearchParams(location.search).has('novoice');
  let json = noVoice ? null : await fetchJson<{ lines?: VoiceLine[]; lang?: string }>(voiceUrl);
  if (!noVoice && !json?.lines?.length && voiceUrl !== 'voice.json') {
    console.warn(`[foulee] ${voiceUrl} missing — using the default voice.json`);
    voiceUrl = 'voice.json';
    json = await fetchJson<{ lines?: VoiceLine[]; lang?: string }>(voiceUrl);
  }
  let real = 0;
  if (json?.lines?.length) {
    const decoded = await mapLimit(json.lines, 4, async (line) => {
      const buffer = line.file ? await decodeLine(line.file, voiceUrl) : null;
      return buffer ? { line: { ...line, duration: buffer.duration }, buffer } : null;
    });
    for (const d of decoded) {
      if (d) {
        lines.set(d.line.id, d);
        real++;
      }
    }
  }
  for (const id of REQUIRED_LINES) {
    if (lines.has(id)) continue;
    const alias = VOICE_ALIASES[id] ? lines.get(VOICE_ALIASES[id]) : undefined;
    // alias with real audio (e.g. pace_down for slowing_beat), else speech/beep
    lines.set(id, alias && alias.buffer ? alias : fallbackVoice(id));
  }
  const missing = REQUIRED_LINES.filter((id) => !lines.get(id)?.buffer && !id.startsWith('countdown_')).length;
  const source = real === 0 ? 'fallback' : missing === 0 ? 'voice' : 'partial';
  if (source !== 'voice') console.info(`[foulee] voice: ${real} real lines, rest = fallback`);
  return { lines, source, lang: json?.lang };
}

export const COUNTDOWN_IDS = ['countdown_3', 'countdown_2', 'countdown_1', 'countdown_go'] as const;

/**
 * The shared countdown clips of the default public/voice.json (short English "Three! Two! One! Go!"),
 * used when a coach's own clips are missing or too long for the beat. Empty map if unavailable.
 */
export async function loadSharedCountdown(): Promise<Map<string, DecodedVoice>> {
  const out = new Map<string, DecodedVoice>();
  const json = await fetchJson<{ lines?: VoiceLine[] }>('voice.json');
  const lines = (json?.lines ?? []).filter((l) => (COUNTDOWN_IDS as readonly string[]).includes(l.id) && l.file);
  await Promise.all(
    lines.map(async (line) => {
      const buffer = await decodeUrl(line.file);
      if (buffer) out.set(line.id, { line: { ...line, role: 'countdown', duration: buffer.duration }, buffer });
    }),
  );
  return out.size === COUNTDOWN_IDS.length ? out : new Map();
}
