// DJ mix maths (pure, unit-tested in mix.test.ts): how long two tracks overlap, where the blend starts and
// how the outgoing one is rate-matched so both beat grids stay locked for the whole blend.
import { tempoError } from './selection';

/** Two tracks whose cadences differ by at most this much (relative) count as the same pace. */
export const SAME_PACE_TOLERANCE = 0.04;

export interface MixConfig {
  /** same pace: blend length (s), ending at the end of the outgoing track */
  SAME_PACE_SEC: number;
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
  /** blend length in outgoing bars */
  bars: number;
  /**
   * playbackRate for the outgoing track from the mix point on: its beats then fall exactly on the
   * incoming ones (1 = untouched; only used for same-pace blends, at most ±SAME_PACE_TOLERANCE).
   */
  outRate: number;
}

/**
 * Plan a crossfade starting at a beat with `outLeft` seconds of outgoing audio left (at rate 1).
 * Same pace → an equal-power SAME_PACE_SEC blend (never past the end of the outgoing audio at its matched
 * rate). Tempo change → TEMPO_CHANGE_BARS, no rate change.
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
  const fade = Math.max(0.02, Math.min(cfg.SAME_PACE_SEC, left));
  return { samePace: true, fade, bars: fade / o.bar, outRate };
}

export interface EndCrossfadePlan extends CrossfadePlan {
  /** context time the blend starts (a beat of the outgoing track when one is close enough) */
  start: number;
}

/**
 * End-of-track blend: the fade ENDS when the outgoing track runs out. It starts on the outgoing beat closest
 * to `end − fade` (fade = SAME_PACE_SEC at the same pace, TEMPO_CHANGE_BARS across a tempo change), never
 * before `earliest`; the fade length is then exactly what is left of the outgoing audio from that beat
 * (at its matched playback rate), so both sides reach their final level as the outgoing track ends.
 */
export function planEndCrossfade(
  o: { outCadence: number; inCadence: number; bar: number; end: number; beats: number[]; earliest: number },
  cfg: MixConfig,
): EndCrossfadePlan {
  const same = samePace(o.inCadence, o.outCadence);
  const outRate = same ? o.inCadence / o.outCadence : 1;
  const r = Math.max(1, outRate);
  const want = same ? cfg.SAME_PACE_SEC : cfg.TEMPO_CHANGE_BARS * o.bar;
  // the outgoing audio from start s lasts (end − s) / r at the matched rate
  const ideal = o.end - want * r;
  const beatLen = o.bar / 4;
  let start = Math.max(ideal, o.earliest);
  let best = Infinity;
  for (const b of o.beats) {
    if (b < o.earliest || b >= o.end - 0.05) continue;
    const d = Math.abs(b - ideal);
    // keep the blend close to its target length: only beats within one beat of the ideal start
    if (d <= beatLen * 1.01 && d < best) {
      best = d;
      start = b;
    }
  }
  const fade = Math.max(0.02, (o.end - start) / r);
  return { samePace: same, fade, bars: fade / o.bar, outRate, start };
}
