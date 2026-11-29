import { useCallback, useEffect, useRef, useState, useSyncExternalStore } from 'react';
import { loadEngine, mockState, type Engine, type EngineState, type LoadEngineOptions } from '../engine';

export type EngineOpts = LoadEngineOptions;

const release = (e: Engine) => (e.dispose ? e.dispose() : e.stop());

/**
 * Loads an engine. Without opts: the shared singleton. With opts (Revision 3): a dedicated engine
 * for this session, stopped on unmount. `engine` stays null while audio decodes.
 */
export function useEngine(opts?: EngineOpts) {
  const [engine, setEngine] = useState<Engine | null>(null);
  const [error, setError] = useState<string | null>(null);
  useEffect(() => {
    let alive = true;
    let made: Engine | null = null;
    loadEngine(opts).then(
      (e) => {
        made = e;
        if (alive) setEngine(e);
        else if (opts) release(e);
      },
      (e: unknown) => alive && setError(String(e)),
    );
    return () => {
      alive = false;
      if (opts && made) release(made);
    };
    // opts is read once per mount on purpose
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);
  return { engine, error };
}

/** Calls engine.setTargetCadence when the engine build supports it (Revision 3). */
export function setTargetCadence(engine: Engine | null, spm: number | null) {
  engine?.setTargetCadence?.(spm);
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

/** Request 1000 px artwork for large covers on high-density screens. */
export const bigCover = (url: string) => url.replace(/\/\d+x\d+-(\d{6}-\d+-\d+-\d+\.jpg)$/, '/1000x1000-$1');

const tintCache = new Map<string, string>();
export const DEFAULT_TINT = '#2A1F3D';

/**
 * Background tint for the player, from the cover's average colour (darkened so white text stays readable).
 * Falls back to DEFAULT_TINT when the cover is missing or cannot be read (CORS, offline).
 */
export function useCoverTint(url: string | null | undefined): string {
  const [tint, setTint] = useState(() => (url && tintCache.get(url)) || DEFAULT_TINT);
  useEffect(() => {
    if (!url) {
      setTint(DEFAULT_TINT);
      return;
    }
    const hit = tintCache.get(url);
    if (hit) {
      setTint(hit);
      return;
    }
    let alive = true;
    const img = new Image();
    img.crossOrigin = 'anonymous';
    img.onload = () => {
      try {
        const c = document.createElement('canvas');
        c.width = c.height = 16;
        const g = c.getContext('2d');
        if (!g) return;
        g.drawImage(img, 0, 0, 16, 16);
        const d = g.getImageData(0, 0, 16, 16).data;
        // Weight colourful pixels up so the tint is the cover's colour, not the grey average of it.
        let r = 0, gr = 0, b = 0, n = 0;
        for (let i = 0; i < d.length; i += 4) {
          const mx = Math.max(d[i], d[i + 1], d[i + 2]) / 255;
          const mn = Math.min(d[i], d[i + 1], d[i + 2]) / 255;
          const w = 0.05 + (mx - mn) ** 2 * (mx > 0.12 ? 4 : 0.5);
          r += d[i] * w; gr += d[i + 1] * w; b += d[i + 2] * w; n += w;
        }
        const out = darken(r / n, gr / n, b / n);
        tintCache.set(url, out);
        if (alive) setTint(out);
      } catch {
        /* tainted canvas: keep the default */
      }
    };
    img.src = url;
    return () => {
      alive = false;
    };
  }, [url]);
  return tint;
}

/** Keep the hue, cap lightness at ~24 % and keep some saturation so it still reads as a colour. */
function darken(r: number, g: number, b: number): string {
  const max = Math.max(r, g, b) / 255;
  const min = Math.min(r, g, b) / 255;
  const l = (max + min) / 2;
  const d = max - min;
  let h = 0;
  const s = d === 0 ? 0 : d / (1 - Math.abs(2 * l - 1));
  if (d !== 0) {
    const R = r / 255, G = g / 255, B = b / 255;
    if (max === R) h = ((G - B) / d) % 6;
    else if (max === G) h = (B - R) / d + 2;
    else h = (R - G) / d + 4;
    h *= 60;
    if (h < 0) h += 360;
  }
  const sat = Math.round(Math.min(72, Math.max(s * 100, d === 0 ? 0 : 35)));
  const light = Math.round(Math.min(30, Math.max(18, l * 100 * 0.55)));
  return `hsl(${Math.round(h)} ${sat}% ${light}%)`;
}
