// Pure rhythm-loss state machine (unit-tested in rhythm.test.ts).
//
//  ok ──(off by > tol)──▶ drifting(dir, since)
//  drifting ──(back in range)──▶ ok
//  drifting(slow) ──(sustained)──▶ warning(until)       action 'warn'
//  drifting(fast) ──(sustained)──▶ transition           action 'walkman_fast'
//  warning ──(back in range)──▶ ok                      action 'back_on_beat'
//  warning ──(now too fast)──▶ drifting(fast)           action 'clear'
//  warning ──(until reached, still slow)──▶ transition  action 'walkman_slow'
//  Track changes (walkman_fast / walkman_slow) also wait for `settled` (pace no longer moving).
//  transition: frozen until the engine calls resetRhythm() (new track landed).

export type Drift = 'ok' | 'slow' | 'fast';

export type RhythmPhase =
  | { kind: 'ok' }
  | { kind: 'drifting'; dir: 'slow' | 'fast'; since: number }
  | { kind: 'warning'; until: number }
  | { kind: 'transition' };

export type RhythmAction = 'none' | 'warn' | 'back_on_beat' | 'clear' | 'walkman_slow' | 'walkman_fast';

export interface RhythmInput {
  now: number;
  pace: number;
  /** cadence implied by the playing track (bpm × stepsPerBeat) */
  cadence: number;
  /** grace length if a warning starts now (warning line + ~2 bars); the engine may refine `until` afterwards */
  graceSec: number;
  /** false while the pace is still moving (e.g. the sensor's smoothed value gliding): track changes wait */
  settled?: boolean;
}

export interface RhythmConfig {
  tolerance: number;
  /** how long a drift must last before acting (s) */
  sustain: number;
}

export function resetRhythm(): RhythmPhase {
  return { kind: 'ok' };
}

/** Relative drift of the runner vs the track: slow = pace more than tol below the track. */
export function driftOf(pace: number, cadence: number, tol: number): Drift {
  const e = (pace - cadence) / pace;
  if (e < -tol) return 'slow';
  if (e > tol) return 'fast';
  return 'ok';
}

export function stepRhythm(
  phase: RhythmPhase,
  i: RhythmInput,
  cfg: RhythmConfig,
): { phase: RhythmPhase; action: RhythmAction } {
  const d = driftOf(i.pace, i.cadence, cfg.tolerance);
  switch (phase.kind) {
    case 'ok':
      if (d === 'ok') return { phase, action: 'none' };
      return { phase: { kind: 'drifting', dir: d, since: i.now }, action: 'none' };

    case 'drifting':
      if (d === 'ok') return { phase: { kind: 'ok' }, action: 'none' };
      if (d !== phase.dir) return { phase: { kind: 'drifting', dir: d, since: i.now }, action: 'none' };
      if (i.now - phase.since < cfg.sustain) return { phase, action: 'none' };
      // a fast drift changes the track: wait until the pace has settled so we pick the right one, once
      if (d === 'fast' && i.settled === false) return { phase, action: 'none' };
      if (d === 'slow') return { phase: { kind: 'warning', until: i.now + i.graceSec }, action: 'warn' };
      return { phase: { kind: 'transition' }, action: 'walkman_fast' };

    case 'warning':
      if (d === 'ok') return { phase: { kind: 'ok' }, action: 'back_on_beat' };
      if (d === 'fast') return { phase: { kind: 'drifting', dir: 'fast', since: i.now }, action: 'clear' };
      if (i.now >= phase.until && i.settled !== false) return { phase: { kind: 'transition' }, action: 'walkman_slow' };
      return { phase, action: 'none' };

    case 'transition':
      return { phase, action: 'none' };
  }
}
