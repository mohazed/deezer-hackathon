// React hook: phone accelerometer → smoothed cadence → engine pace.
import { useCallback, useEffect, useRef, useState } from 'react';
import { CadenceTracker, type CadenceStatus } from './cadence';

export type SensorStatus =
  | 'off' // not started
  | 'insecure' // page not served over HTTPS: browsers hide motion sensors
  | 'unsupported' // no DeviceMotionEvent, or no data arrives (desktop)
  | 'denied' // iOS permission refused
  | CadenceStatus; // 'waiting' | 'idle' | 'tracking'

export interface SensorState {
  status: SensorStatus;
  /** smoothed cadence (steps/min), null until the first lock */
  spm: number | null;
  confidence: number;
  /** increments on every detected step (drives the step pulse) */
  steps: number;
}

const UPDATE_MS = 250;
const NO_DATA_MS = 2000;

type PermissionFn = () => Promise<'granted' | 'denied'>;

/**
 * `onPace` receives the rounded smoothed cadence, only while tracking and only when it changes.
 * `enable` must be called from a click (iOS permission prompt).
 */
export function useCadenceSensor(onPace: (spm: number) => void) {
  const [state, setState] = useState<SensorState>({ status: 'off', spm: null, confidence: 0, steps: 0 });
  const tracker = useRef(new CadenceTracker());
  const cleanup = useRef<(() => void) | null>(null);
  const onPaceRef = useRef(onPace);
  useEffect(() => {
    onPaceRef.current = onPace;
  }, [onPace]);

  const disable = useCallback(() => {
    cleanup.current?.();
    cleanup.current = null;
    setState({ status: 'off', spm: null, confidence: 0, steps: 0 });
  }, []);

  const enable = useCallback(async () => {
    if (cleanup.current) return;
    if (!window.isSecureContext) return setState((s) => ({ ...s, status: 'insecure' }));
    if (typeof DeviceMotionEvent === 'undefined') return setState((s) => ({ ...s, status: 'unsupported' }));
    const ask = (DeviceMotionEvent as unknown as { requestPermission?: PermissionFn }).requestPermission;
    if (typeof ask === 'function') {
      try {
        if ((await ask()) !== 'granted') return setState((s) => ({ ...s, status: 'denied' }));
      } catch {
        return setState((s) => ({ ...s, status: 'denied' }));
      }
    }

    const tr = tracker.current;
    tr.reset();
    let gotData = false;
    let steps = 0;
    let lastSent: number | null = null;

    const onMotion = (e: DeviceMotionEvent) => {
      const a = e.accelerationIncludingGravity ?? e.acceleration;
      if (!a || a.x === null || a.y === null || a.z === null) return;
      gotData = true;
      if (tr.push(performance.now() / 1000, a.x, a.y, a.z)) {
        steps++;
        setState((s) => ({ ...s, steps }));
      }
    };
    window.addEventListener('devicemotion', onMotion);

    const tick = setInterval(() => {
      const r = tr.update(performance.now() / 1000);
      setState((s) => ({ ...s, status: r.status, spm: r.spm, confidence: r.confidence }));
      if (r.status === 'tracking' && r.spm !== null) {
        const v = Math.round(r.spm);
        if (v !== lastSent) {
          lastSent = v;
          onPaceRef.current(v);
        }
      }
    }, UPDATE_MS);

    const noData = setTimeout(() => {
      if (!gotData) {
        cleanup.current?.();
        cleanup.current = null;
        setState((s) => ({ ...s, status: 'unsupported' }));
      }
    }, NO_DATA_MS);

    // keep the screen (and the sensor) alive while running
    let lock: { release(): Promise<void> } | null = null;
    const nav = navigator as unknown as { wakeLock?: { request(t: 'screen'): Promise<{ release(): Promise<void> }> } };
    nav.wakeLock?.request('screen').then(
      (l) => (lock = l),
      () => {},
    );

    cleanup.current = () => {
      window.removeEventListener('devicemotion', onMotion);
      clearInterval(tick);
      clearTimeout(noData);
      void lock?.release().catch(() => {});
    };
    setState({ status: 'waiting', spm: null, confidence: 0, steps: 0 });
  }, []);

  useEffect(() => () => cleanup.current?.(), []);

  return { sensor: state, enable, disable };
}
