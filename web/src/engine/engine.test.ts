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
  it('a same-pace steady transition is a 5 s beat-matched crossfade ending at the end of the track, flagged paceChanged: false', async () => {
    const { e, step } = await started([track(86), track(86.4), track(85.7)]);
    let tx: Peek = null;
    step(30, () => {
      tx ??= (e as Peek).pending;
    });
    expect(tx).not.toBeNull();
    expect(tx.kind).toBe('crossfade');
    expect(tx.samePace).toBe(true);
    const out = tx.outgoing;
    const outEnd = out.t0 + out.lt.playEnd;
    const r = Math.max(1, tx.outRate);
    // ≈ 5 s (start snapped to a beat), and the fade ends exactly when the outgoing track ends
    expect(tx.fadeIn).toBeGreaterThan(4.3);
    expect(tx.fadeIn).toBeLessThan(5.7);
    expect(tx.D + tx.fadeOut * r).toBeCloseTo(outEnd, 3);
    expect(tx.fadeOut).toBe(tx.fadeIn);
    const changes = e.getState().events.filter((x) => x.type === 'track_change');
    expect(changes.length).toBe(2);
    expect(changes[1].paceChanged).toBe(false);
    expect(changes[1].reason).toBe('steady');
    e.dispose();
  });

  it('previews play once: no loop, the track lasts its 30 s preview at most', async () => {
    const hype = track(86);
    hype.track.energy = 1; // a banger used to get looped up to 2 minutes
    hype.track.moods = ['energie'];
    const { e, step } = await started([hype, track(86.3), track(85.8)]);
    const inst: Peek = (e as Peek).currentInst;
    expect(inst.lt.loop).toBeNull();
    expect(inst.lt.playEnd).toBeLessThanOrEqual(30);
    step(60);
    for (const seg of (e as Peek).timeline) expect(seg.inst.lt.loop).toBeNull();
    e.dispose();
  });

  it('the BPM of the music playing is in the engine state and follows each track change', async () => {
    const { e, step } = await started([track(86), track(86.4), track(85.7)]);
    const seen: number[] = [];
    e.subscribe((st) => {
      if (st.current && st.trackBpm !== seen[seen.length - 1]) seen.push(st.trackBpm!);
      if (st.current) expect(st.trackBpm).toBe(st.current.bpm);
    });
    expect(e.getState().trackBpm).toBe(e.getState().current!.bpm);
    step(60);
    expect(new Set(seen).size).toBeGreaterThanOrEqual(2);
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

  it('strict no-repeat: an off-tempo unplayed track comes before any repeat', async () => {
    const { e, step } = await started([track(86), track(86.3), track(100)], 3);
    step(95);
    const ids = e.getState().events.filter((x) => x.type === 'track_change').map((x) => x.label.split(' — ')[0]);
    expect(ids.length).toBeGreaterThanOrEqual(3);
    expect(new Set(ids.slice(0, 3)).size).toBe(3);
    e.dispose();
  });

  it('frees the decoded audio of tracks n-3 and older, keeps n, n-1 and n-2', async () => {
    const tracks = [86, 86.2, 85.8, 86.5, 85.5, 86.1, 85.9, 86.4].map(track);
    const { e, step } = await started(tracks, 5);
    step(30 * 6);
    type Pool = { catalog: { track: { id: number } }[]; played: number[]; evicted: Set<number> };
    const p = e as unknown as Pool;
    expect(p.played.length).toBeGreaterThanOrEqual(5);
    const ids = new Set(p.catalog.map((l) => l.track.id));
    const keep = new Set(p.played.slice(-3));
    for (const id of keep) expect(ids.has(id)).toBe(true);
    for (const id of p.played.filter((x) => !keep.has(x))) {
      expect(ids.has(id)).toBe(false);
      expect(p.evicted.has(id)).toBe(true);
    }
    e.dispose();
  });

  it('sprint is a toggle: faster music across several tracks until stopSprint', async () => {
    const tracks = [86, 86.3, 85.8, 96, 98, 99, 97, 95.5, 86.1].map(track);
    const { e, step } = await started(tracks, 2);
    e.setPace(172);
    step(5);
    e.sprint();
    step(100); // well past one 30 s preview
    expect(e.getState().mode).toBe('sprint');
    expect(e.getState().trackBpm ?? 0).toBeGreaterThan(93);
    e.stopSprint();
    expect(e.getState().mode).toBe('run');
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
  }, 20_000); // simulates 6 sessions of 60 s each: slower than the 5 s default
});

describe('FouleeEngine: coach line variants', () => {
  const buf = (d: number) => ({ duration: d, sampleRate: 44100, numberOfChannels: 1, length: d * 44100 }) as AudioBuffer;
  it('picks script variants at random, never one of the last few, and peek matches the next play', () => {
    const e = new FouleeEngine([track(86)], 'catalog', 1, new Map(), 'fallback', { voiceUrl: null, rng: seededRandom(3) });
    // renders arrive out of order: gaps in the indices are fine
    e.addLines([0, 1, 2, 4, 5, 6, 7, 9].map((i) => ({ key: `recup_start~${i}`, text: `r${i}`, role: 'coach' as const, buffer: buf(1 + i / 10) })));
    const seen: string[] = [];
    for (let k = 0; k < 200; k++) {
      const peek = (e as Peek).lineFor('recup_start').line.text;
      const got = (e as Peek).lineFor('recup_start', undefined, true).line.text;
      expect(got).toBe(peek);
      expect(seen.slice(-4)).not.toContain(got);
      seen.push(got);
    }
    expect(new Set(seen).size).toBe(8);
  });

  it('falls back to the coach voice.json clips, `<id>~<n>` included', () => {
    const v = (id: string) => ({ line: { id, role: 'coach' as const, text: id, file: '', duration: 1 }, buffer: buf(1) });
    const voices = new Map([['sprint_end', v('sprint_end')], ['sprint_end~1', v('sprint_end~1')], ['sprint_end~2', v('sprint_end~2')]]);
    const e = new FouleeEngine([track(86)], 'catalog', 1, voices, 'voice', { voiceUrl: null, rng: seededRandom(4) });
    const got = new Set(Array.from({ length: 30 }, () => (e as Peek).lineFor('sprint_end', undefined, true).line.text));
    expect(got).toEqual(new Set(['sprint_end', 'sprint_end~1', 'sprint_end~2']));
  });
});
