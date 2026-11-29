// FouleeEngine with a fake AudioContext: the clock is driven by hand and tick() is called directly.
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { FouleeEngine, TUNING } from './engine';
import type { DecodedTrack } from './devCatalog';
import { seededRandom } from './selection';
import type { Track } from './types';

class FakeParam {
  value = 0;
  setValueAtTime() {
    return this;
  }
  linearRampToValueAtTime() {
    return this;
  }
  exponentialRampToValueAtTime() {
    return this;
  }
  cancelScheduledValues() {
    return this;
  }
  cancelAndHoldAtTime() {
    return this;
  }
  setTargetAtTime() {
    return this;
  }
}

class FakeNode {
  connect<T>(n: T): T {
    return n;
  }
  disconnect() {}
}

class FakeCtx {
  static last: FakeCtx | null = null;
  currentTime = 0;
  state = 'running';
  baseLatency = 0;
  destination = new FakeNode();
  constructor() {
    FakeCtx.last = this;
  }
  async resume() {}
  async suspend() {}
  async close() {}
  createGain() {
    return Object.assign(new FakeNode(), { gain: new FakeParam() });
  }
  createDynamicsCompressor() {
    return Object.assign(new FakeNode(), {
      threshold: new FakeParam(),
      knee: new FakeParam(),
      ratio: new FakeParam(),
      attack: new FakeParam(),
      release: new FakeParam(),
    });
  }
  createBufferSource() {
    return Object.assign(new FakeNode(), {
      buffer: null,
      loop: false,
      loopStart: 0,
      loopEnd: 0,
      playbackRate: new FakeParam(),
      onended: null,
      start() {},
      stop() {},
    });
  }
}

class FakeBuffer {
  length: number;
  sampleRate: number;
  numberOfChannels: number;
  duration: number;
  private data: Float32Array;
  constructor(o: { length: number; sampleRate: number; numberOfChannels?: number }) {
    this.length = o.length;
    this.sampleRate = o.sampleRate;
    this.numberOfChannels = o.numberOfChannels ?? 1;
    this.duration = o.length / o.sampleRate;
    this.data = new Float32Array(o.length);
  }
  getChannelData() {
    return this.data;
  }
}

const g = globalThis as Record<string, unknown>;
const saved: Record<string, unknown> = {};
beforeEach(() => {
  for (const k of ['AudioContext', 'AudioBuffer', 'requestAnimationFrame', 'cancelAnimationFrame']) saved[k] = g[k];
  g.AudioContext = FakeCtx;
  g.AudioBuffer = FakeBuffer;
  g.requestAnimationFrame = () => 0;
  g.cancelAnimationFrame = () => {};
});
afterEach(() => {
  for (const k of Object.keys(saved)) g[k] = saved[k];
});

let nextId = 1;
/** A 30 s low-energy preview (plays once, no loop) with a regular beat grid. */
function track(bpm: number): DecodedTrack {
  const p = 60 / bpm;
  const beats: number[] = [];
  for (let t = 0.2; t < 29.9; t += p) beats.push(+t.toFixed(4));
  const downbeats = beats.filter((_, i) => i % 4 === 0);
  const t: Track = {
    id: nextId++,
    title: `T${bpm}`,
    artist: 'A',
    cover: '',
    file: '',
    duration: 30,
    bpm,
    beats,
    downbeats,
    hookStart: 10,
    energy: 0.2,
    calm: false,
  };
  return { track: t, buffer: { duration: 30, sampleRate: 44100, numberOfChannels: 2, length: 30 * 44100 } as AudioBuffer };
}

// eslint-disable-next-line @typescript-eslint/no-explicit-any
type Peek = any;

async function started(tracks: DecodedTrack[], seed = 1) {
  const e = new FouleeEngine(tracks, 'catalog', tracks.length, new Map(), 'fallback', { voiceUrl: null, rng: seededRandom(seed) });
  e.setPace(172);
  await e.start();
  const ctx = FakeCtx.last!;
  const step = (sec: number, each?: () => void) => {
    const end = ctx.currentTime + sec;
    while (ctx.currentTime < end) {
      ctx.currentTime = +(ctx.currentTime + TUNING.TICK_MS / 1000).toFixed(4);
      (e as Peek).tick();
      each?.();
    }
  };
  return { e, ctx, step };
}

describe('FouleeEngine: music follows the pace, not the target', () => {
  it('moving the target alone never changes the track', async () => {
    const { e, step } = await started([track(86), track(86.5), track(90), track(95)]);
    const first = e.getState().current!.id;
    // the preview starts on its first downbeat (~3 s in) and the steady blend starts ~17 s before its end:
    // stay inside the first ~9 s
    step(1);
    e.setTargetCadence(190);
    expect((e as Peek).pending).toBeNull();
    step(3);
    e.setTargetCadence(150);
    step(4);
    expect(e.getState().current!.id).toBe(first);
    expect(e.getState().events.filter((x) => x.type === 'track_change')).toHaveLength(1); // the opener only
    expect(e.getState().targetCadence).toBe(150);
    const tgt = e.getState().events.filter((x) => x.label.startsWith('Target cadence'));
    expect(tgt.every((x) => x.paceChanged === false)).toBe(true);
    e.dispose();
  });

  it('the next track is picked at the measured pace even with a far target', async () => {
    const { e, step } = await started([track(86), track(86.5), track(85.5), track(95), track(96)]);
    e.setTargetCadence(190);
    step(12); // the preview nears its end: steady transition at the runner's pace
    const cur = e.getState().current!;
    expect(Math.abs(cur.bpm * 2 - 172) / 172).toBeLessThanOrEqual(0.04);
    e.dispose();
  });
});

describe('FouleeEngine: same-pace DJ blend', () => {
  it('a same-pace steady transition is a long beat-matched crossfade, flagged paceChanged: false', async () => {
    const { e, step } = await started([track(86), track(86.4), track(85.7)]);
    let tx: Peek = null;
    step(12, () => {
      tx ??= (e as Peek).pending;
    });
    expect(tx).not.toBeNull();
    expect(tx.kind).toBe('crossfade');
    expect(tx.samePace).toBe(true);
    const bar = (4 * 60) / tx.outgoing.lt.track.bpm;
    expect(tx.fadeIn).toBeCloseTo(Math.min(TUNING.XFADE_BARS_SAME_TEMPO * bar, TUNING.XFADE_SAME_TEMPO_MAX_SEC), 1);
    expect(tx.fadeIn).toBeGreaterThan(8);
    expect(tx.fadeOut).toBe(tx.fadeIn);
    const changes = e.getState().events.filter((x) => x.type === 'track_change');
    expect(changes.length).toBe(2);
    expect(changes[1].paceChanged).toBe(false);
    expect(changes[1].reason).toBe('steady');
    e.dispose();
  });

  it('a session never repeats a track while others fit', async () => {
    const tracks = [86, 86.2, 85.8, 86.5, 85.5].map(track);
    const { e, step } = await started(tracks, 7);
    step(30 * 4);
    const ids = e.getState().events.filter((x) => x.type === 'track_change').map((x) => x.label);
    expect(ids.length).toBeGreaterThanOrEqual(4);
    expect(new Set(ids.slice(0, 5)).size).toBe(Math.min(5, ids.length));
    e.dispose();
  });

  it('different seeds open and continue in a different order', async () => {
    const orders = new Set<string>();
    for (const seed of [1, 2, 3, 4, 5, 6]) {
      const tracks = [86, 86.2, 85.8, 86.5, 85.5].map(track);
      const { e, step } = await started(tracks, seed);
      step(30 * 2);
      orders.add(
        e
          .getState()
          .events.filter((x) => x.type === 'track_change')
          .map((x) => x.label)
          .join('|'),
      );
      e.dispose();
    }
    expect(orders.size).toBeGreaterThan(2);
  });
});
