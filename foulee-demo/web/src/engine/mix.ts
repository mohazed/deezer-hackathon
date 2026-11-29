// DJ mix maths (pure, unit-tested in mix.test.ts): how long two tracks overlap and how the outgoing one
// is rate-matched so both beat grids stay locked for the whole blend.
import { tempoError } from './selection';

/** Two tracks whose cadences differ by at most this much (relative) count as the same pace. */
export const SAME_PACE_TOLERANCE = 0.04;

export interface MixConfig {
  /** same pace: blend length in bars of the outgoing track */
  SAME_PACE_BARS: number;
  /** same pace: never longer than this (s), whatever the tempo */
  SAME_PACE_MAX_SEC: number;
  /** tempo change: short blend (bars) so two different tempos clash as little as possible */
  TEMPO_CHANGE_BARS: number;
}

export function samePace(cadenceA: number, cadenceB: number): boolean {
  return tempoError(cadenceA, cadenceB) <= SAME_PACE_TOLERANCE;
}

export interface CrossfadePlan {
  samePace: boolean;
  /** fade length (s), the same for both sides (equal-power) */
  fade: number;
  /** blend length in outgoing bars, after capping */
  bars: number;
  /**
   * playbackRate for the outgoing track from the mix point on: its beats then fall exactly on the
   * incoming ones (1 = untouched; only used for same-pace blends, at most ±SAME_PACE_TOLERANCE).
   */
  outRate: number;
}

/**
 * Plan a crossfade at a shared downbeat.
 * Same pace → a long beat-matched blend (SAME_PACE_BARS bars, capped to SAME_PACE_MAX_SEC and to the audio
 * the outgoing track has left at its matched rate). Tempo change → TEMPO_CHANGE_BARS, no rate change.
 */
export function planCrossfade(
  o: { outCadence: number; inCadence: number; bar: number; outLeft: number },
  cfg: MixConfig,
): CrossfadePlan {
  const same = samePace(o.inCadence, o.outCadence);
  if (!same) {
    const fade = Math.max(0.02, Math.min(cfg.TEMPO_CHANGE_BARS * o.bar, o.outLeft));
    return { samePace: false, fade, bars: fade / o.bar, outRate: 1 };
  }
  const outRate = o.inCadence / o.outCadence;
  // at rate r the outgoing buffer is consumed r times faster
  const left = o.outLeft / Math.max(1, outRate);
  const fade = Math.max(0.02, Math.min(cfg.SAME_PACE_BARS * o.bar, cfg.SAME_PACE_MAX_SEC, left));
  return { samePace: true, fade, bars: fade / o.bar, outRate };
}
