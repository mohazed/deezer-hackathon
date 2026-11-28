import { useCallback, useEffect, useRef, useState, useSyncExternalStore } from 'react';
import { loadEngine, mockState, type Engine, type EngineState } from '../engine';

/** Loads the engine once. `engine` stays null while audio decodes. */
export function useEngine() {
  const [engine, setEngine] = useState<Engine | null>(null);
  const [error, setError] = useState<string | null>(null);
  useEffect(() => {
    loadEngine().then(setEngine, (e: unknown) => setError(String(e)));
  }, []);
  return { engine, error };
}

/** Live engine state; falls back to `mockState` until the engine is loaded. */
export function useEngineState(engine: Engine | null): EngineState {
  const subscribe = useCallback((fn: () => void) => (engine ? engine.subscribe(fn) : () => {}), [engine]);
  const get = useCallback(() => (engine ? engine.getState() : mockState), [engine]);
  return useSyncExternalStore(subscribe, get);
}

/** Metres per step: stride grows with cadence (simple model for the demo). */
export const stride = (pace: number) => 0.6 + (pace - 120) * 0.008;

/** Elapsed run time and distance, integrated while music plays. */
export function useRunStats(playing: boolean, pace: number) {
  const [stats, setStats] = useState({ elapsed: 0, km: 0 });
  const paceRef = useRef(pace);
  useEffect(() => {
    paceRef.current = pace;
  }, [pace]);
  useEffect(() => {
    if (!playing) return;
    let last = performance.now();
    const id = setInterval(() => {
      const now = performance.now();
      const dt = (now - last) / 1000;
      last = now;
      const p = paceRef.current;
      setStats((s) => ({ elapsed: s.elapsed + dt, km: s.km + (p * stride(p) * dt) / 60000 }));
    }, 250);
    return () => clearInterval(id);
  }, [playing]);
  return stats;
}

/** True for `ms` after `key` changes (skips the first value). */
export function usePulseOnChange(key: unknown, ms: number) {
  const [on, setOn] = useState(false);
  const first = useRef(true);
  useEffect(() => {
    if (first.current) {
      first.current = false;
      return;
    }
    setOn(true);
    const id = setTimeout(() => setOn(false), ms);
    return () => clearTimeout(id);
  }, [key, ms]);
  return on;
}
