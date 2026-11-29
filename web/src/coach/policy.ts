// Run-session talk policy: the coach speaks only when the pace changes, at each kilometre, and for the
// session structure (welcome, countdowns). Never about the artist or the track, never on a same-pace track
// change, never small talk. Pure (no audio, no clock): the engine asks `allow()` before scheduling a line.
// Gym sessions use their own player (src/gym/audio.ts) and are not affected.

export type RunLineKind =
  /** welcome, countdown beeps/words: always allowed, does not start the quiet period */
  | 'structure'
  /** km_<n>: always allowed, starts the quiet period */
  | 'km'
  /** programmed target change (effort/recovery switch, sprint over, new target cadence) */
  | 'phase'
  /** the runner clearly drifts off the beat / the music follows a faster or slower runner */
  | 'drift'
  /** everything else: DJ intros, artist/friend messages, steady chatter, back-on-beat praise */
  | 'muted';

export type LineRole = 'coach' | 'countdown' | 'artist' | 'friend';

const PHASE = /^(recup_start|recup_end|sprint_end|run_target_cadence(_\d+)?)([~@].*)?$/;
const DRIFT = /^(rhythm_warning(_fast|_slow)?|slowing_beat|speeding_beat|pace_up|pace_down)([~@].*)?$/;

export function classifyRunLine(id: string, role?: LineRole): RunLineKind {
  if (role === 'artist' || role === 'friend') return 'muted';
  if (role === 'countdown' || id.startsWith('countdown_')) return 'structure';
  if (id === 'welcome') return 'structure';
  if (/^km_\d+$/.test(id)) return 'km';
  if (PHASE.test(id)) return 'phase';
  if (DRIFT.test(id)) return 'drift';
  return 'muted'; // dj@<id>, steady, back_on_beat, artist_km5, friend_cheer, unknown ids
}

export interface RunVoicePolicyOptions {
  /** quiet period after any spoken line before a drift line may play (s) */
  minGapSec?: number;
  /** anti-spam gap between two programmed phase lines (s): a real phase change is always worth saying */
  phaseGapSec?: number;
}

export const RUN_MIN_GAP_SEC = 25;
export const RUN_PHASE_GAP_SEC = 8;

export interface RunVoiceState {
  /** start time of the last line that counts for the quiet period (km, phase, drift) */
  lastAt: number;
  lastPhaseAt: number;
}

export const INITIAL_RUN_VOICE: RunVoiceState = { lastAt: -Infinity, lastPhaseAt: -Infinity };

/** Pure decision: may line `id` play at time `at` (seconds, any monotonic clock)? */
export function decideRunLine(
  state: RunVoiceState,
  id: string,
  role: LineRole | undefined,
  at: number,
  opts: RunVoicePolicyOptions = {},
): { allow: boolean; kind: RunLineKind; state: RunVoiceState } {
  const minGap = opts.minGapSec ?? RUN_MIN_GAP_SEC;
  const phaseGap = opts.phaseGapSec ?? RUN_PHASE_GAP_SEC;
  const kind = classifyRunLine(id, role);
  switch (kind) {
    case 'structure':
      return { allow: true, kind, state };
    case 'km':
      return { allow: true, kind, state: { ...state, lastAt: at } };
    case 'phase':
      if (at - state.lastPhaseAt < phaseGap) return { allow: false, kind, state };
      return { allow: true, kind, state: { lastAt: at, lastPhaseAt: at } };
    case 'drift':
      if (at - state.lastAt < minGap) return { allow: false, kind, state };
      return { allow: true, kind, state: { ...state, lastAt: at } };
    default:
      return { allow: false, kind, state };
  }
}

/** Stateful wrapper for the engine: `if (!policy.allow(id, line.role, at)) return null;` */
export class RunVoicePolicy {
  private state: RunVoiceState = INITIAL_RUN_VOICE;
  private opts: RunVoicePolicyOptions;
  constructor(opts: RunVoicePolicyOptions = {}) {
    this.opts = opts;
  }
  allow(id: string, role: LineRole | undefined, at: number): boolean {
    const d = decideRunLine(this.state, id, role, at, this.opts);
    this.state = d.state;
    return d.allow;
  }
  reset(): void {
    this.state = INITIAL_RUN_VOICE;
  }
}
