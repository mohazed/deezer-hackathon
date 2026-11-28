// Run recorder (lane D): 1 Hz snapshots of the live engine while a run screen is shown.
// RunScreen (lane A) owns the engine and does not expose it, so we read the engine's debug handle
// `globalThis.__foulee` (set in engine.ts createEngine). If lane A later passes samples in SummaryData,
// App prefers those. Pure part (pushSample) is tested.
import { useEffect, useRef } from 'react';
import type { Engine, EngineState } from '../engine/types';
import type { RunSample } from './run';

export const MAX_SAMPLES = 4 * 3600;

/** Adds a snapshot when the engine is playing; keeps the list bounded. Returns the same array. */
export function pushSample(list: RunSample[], s: Pick<EngineState, 'playing' | 'pace' | 'current' | 'mode'>, t: number): RunSample[] {
  if (!s.playing || !(s.pace > 0)) return list;
  list.push({ t: Math.round(t * 10) / 10, pace: Math.round(s.pace), trackId: s.current?.id ?? null, mode: s.mode });
  if (list.length > MAX_SAMPLES) list.splice(0, list.length - MAX_SAMPLES);
  return list;
}

const liveEngine = (): Engine | null => (globalThis as unknown as { __foulee?: Engine }).__foulee ?? null;

/** Records while `active`; returns a ref to the samples (reset each time `active` turns on). */
export function useRunRecorder(active: boolean) {
  const samples = useRef<RunSample[]>([]);
  useEffect(() => {
    if (!active) return;
    samples.current = [];
    let t = 0;
    const id = setInterval(() => {
      const e = liveEngine();
      if (!e) return;
      const s = e.getState();
      if (s.playing) t += 1;
      pushSample(samples.current, s, t);
    }, 1000);
    return () => clearInterval(id);
  }, [active]);
  return samples;
}
