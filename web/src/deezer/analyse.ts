// Browser analysis of Deezer previews: fetch (proxy) → decode (OfflineAudioContext) → mono ~11 kHz →
// analyseSamples(). Results cached in memory and localStorage (beats never change for a given track id).
import { analyseSamples, type BeatAnalysis } from './beats';
import { previewUrl, withAnalysis } from './client';
import type { FouleeTrack } from './types';

const STORE_KEY = 'foulee.analysis.v2';
const MAX_STORED = 250;
const memory = new Map<number, BeatAnalysis>();

function readStore(): Record<string, BeatAnalysis> {
  try {
    const raw = globalThis.localStorage?.getItem(STORE_KEY);
    return raw ? (JSON.parse(raw) as Record<string, BeatAnalysis>) : {};
  } catch {
    return {};
  }
}

function writeStore(id: number, a: BeatAnalysis): void {
  try {
    const all = readStore();
    all[String(id)] = a;
    const keys = Object.keys(all);
    for (const k of keys.slice(0, Math.max(0, keys.length - MAX_STORED))) delete all[k];
    globalThis.localStorage?.setItem(STORE_KEY, JSON.stringify(all));
  } catch {
    /* quota / private mode: memory cache only */
  }
}

export function cachedAnalysis(id: number): BeatAnalysis | null {
  const m = memory.get(id);
  if (m) return m;
  const s = readStore()[String(id)];
  if (s && Array.isArray(s.beats)) {
    memory.set(id, s);
    return s;
  }
  return null;
}

/** Test hook. */
export function clearAnalysisCache(): void {
  memory.clear();
  try {
    globalThis.localStorage?.removeItem(STORE_KEY);
  } catch {
    /* ignore */
  }
}

/** Decode mp3 bytes to a mono signal at ~11 kHz (integer decimation with a box filter). */
export async function decodeToMono(bytes: ArrayBuffer): Promise<{ x: Float32Array; sr: number }> {
  const Ctx = (globalThis as { OfflineAudioContext?: typeof OfflineAudioContext; webkitOfflineAudioContext?: typeof OfflineAudioContext })
    .OfflineAudioContext ?? (globalThis as { webkitOfflineAudioContext?: typeof OfflineAudioContext }).webkitOfflineAudioContext;
  if (!Ctx) throw new Error('Web Audio indisponible');
  const ctx = new Ctx(1, 1, 44100);
  const buf: AudioBuffer = await new Promise((resolve, reject) => {
    const p = ctx.decodeAudioData(bytes, resolve, reject);
    if (p && typeof (p as Promise<AudioBuffer>).then === 'function') (p as Promise<AudioBuffer>).then(resolve, reject);
  });
  const factor = Math.max(1, Math.round(buf.sampleRate / 11025));
  const n = Math.floor(buf.length / factor);
  const x = new Float32Array(n);
  const chans = Array.from({ length: buf.numberOfChannels }, (_, c) => buf.getChannelData(c));
  const g = 1 / (factor * chans.length);
  for (const ch of chans) {
    for (let i = 0, j = 0; i < n; i++) {
      let s = 0;
      for (let k = 0; k < factor; k++, j++) s += ch[j];
      x[i] += s * g;
    }
  }
  return { x, sr: buf.sampleRate / factor };
}

/** Analyse one Deezer track (cached). Throws on network / decode failure. */
export async function analyseDeezerTrack(t: FouleeTrack, signal?: AbortSignal): Promise<{ track: FouleeTrack; analysis: BeatAnalysis }> {
  const hit = cachedAnalysis(t.id);
  if (hit) return { track: withAnalysis(t, hit), analysis: hit };
  const r = await fetch(previewUrl(t.id), { signal });
  if (!r.ok) throw new Error(`preview ${t.id}: ${r.status}`);
  const { x, sr } = await decodeToMono(await r.arrayBuffer());
  // yield to the UI between the decode and the DSP
  await new Promise((res) => setTimeout(res, 0));
  const a = analyseSamples(x, sr);
  memory.set(t.id, a);
  writeStore(t.id, a);
  return { track: withAnalysis(t, a), analysis: a };
}

/** Run `fn` over items with at most `concurrency` in flight; results keep the input order. */
export async function runPool<T, R>(
  items: T[],
  concurrency: number,
  fn: (item: T, index: number) => Promise<R>,
  signal?: AbortSignal,
): Promise<PromiseSettledResult<R>[]> {
  const out: PromiseSettledResult<R>[] = new Array(items.length);
  let next = 0;
  const worker = async () => {
    while (next < items.length) {
      if (signal?.aborted) return;
      const i = next++;
      try {
        out[i] = { status: 'fulfilled', value: await fn(items[i], i) };
      } catch (e) {
        out[i] = { status: 'rejected', reason: e };
      }
    }
  };
  await Promise.all(Array.from({ length: Math.max(1, Math.min(concurrency, items.length)) }, worker));
  for (let i = 0; i < out.length; i++) if (!out[i]) out[i] = { status: 'rejected', reason: new Error('aborted') };
  return out;
}
