// Pure state machine for the Muscu / Hyrox session (plan v3, section 3).
// No timers, no audio: the UI calls step(state, action, nowMs) and plays the returned effects.
//
//   waiting --go--> countdown(10 s) --> set --endSet--> rest --(10 s left: beeps)--> set
//                                                       rest --notReady--> overtime --go--> countdown
//   set | rest | countdown | overtime --pause--> paused --resume--> countdown
//   last set of last exercise --endSet--> done
import type { GymProgram } from '../session/types';

export type GymPhase = 'waiting' | 'countdown' | 'set' | 'rest' | 'overtime' | 'paused' | 'done';
export type RestKind = 'set' | 'exercise';

export const COUNTDOWN_SEC = 10;
export const REST_BEEP_FROM_SEC = 10;
export const COUNTDOWN_BEEP_FROM_SEC = 3;

export const DEFAULT_GYM_PROGRAM: GymProgram = {
  style: 'muscu',
  exercises: 4,
  setsPerExercise: 4,
  restBetweenSetsSec: 90,
  restBetweenExercisesSec: 180,
};

export interface GymState {
  phase: GymPhase;
  program: GymProgram;
  /** 0-based index of the current set's exercise (during rest: the upcoming one). */
  exercise: number;
  /** 0-based index of the current set within its exercise (during rest: the upcoming one). */
  set: number;
  /** ms timestamp when the current phase started (for paused: when pause began). */
  phaseStart: number;
  /** Length of the timed phase in seconds (countdown / rest), else null. */
  durationSec: number | null;
  restKind: RestKind | null;
  /** Rest nudges already said in this rest. */
  nudgesDone: number;
  /** Smallest remaining whole second already beeped in this phase (Infinity = none yet). */
  lastBeepSec: number;
  said10s: boolean;
  /** Phase we were in when paused. */
  pausedFrom: GymPhase | null;
  /** True when the countdown follows a resume (we say gym_resume instead of gym_countdown). */
  resumed: boolean;
  completedSets: number;
  sessionStart: number | null;
  sessionEnd: number | null;
  /** Total ms spent paused (excluded from the session time). */
  pausedMs: number;
  /** Overrides the music of the next set with this track id (the "chanson surprise" gag). */
  surpriseTrackId: number | null;
}

export type GymAction =
  | { type: 'go' }
  | { type: 'endSet' }
  | { type: 'notReady' }
  | { type: 'pause' }
  | { type: 'resume' }
  | { type: 'tick' }
  | { type: 'setSurprise'; trackId: number | null }
  /** Debug for filming: jump the running rest/countdown to `remainingSec` left. */
  | { type: 'skipTo'; remainingSec: number };

export type GymEffect =
  | { type: 'say'; id: string }
  | { type: 'beep'; long: boolean }
  | { type: 'music'; mode: 'set' | 'rest' | 'pause' | 'stop'; trackId?: number };

export interface StepResult {
  state: GymState;
  effects: GymEffect[];
}

export function totalSets(p: GymProgram): number {
  return Math.max(1, p.exercises) * Math.max(1, p.setsPerExercise);
}

export function initGymState(program: GymProgram): GymState {
  return {
    phase: 'waiting',
    program,
    exercise: 0,
    set: 0,
    phaseStart: 0,
    durationSec: null,
    restKind: null,
    nudgesDone: 0,
    lastBeepSec: Infinity,
    said10s: false,
    pausedFrom: null,
    resumed: false,
    completedSets: 0,
    sessionStart: null,
    sessionEnd: null,
    pausedMs: 0,
    surpriseTrackId: null,
  };
}

/** Seconds elapsed in the current phase (frozen while paused). */
export function elapsedSec(s: GymState, now: number): number {
  if (s.phase === 'waiting' || s.phase === 'done') return 0;
  return Math.max(0, (now - s.phaseStart) / 1000);
}

/** Seconds left in a timed phase (countdown / rest), else null. */
export function remainingSec(s: GymState, now: number): number | null {
  if (s.durationSec == null) return null;
  if (s.phase !== 'countdown' && s.phase !== 'rest') return null;
  return Math.max(0, s.durationSec - elapsedSec(s, now));
}

/** Seconds elapsed since the session started, excluding pauses. */
export function sessionSec(s: GymState, now: number): number {
  if (s.sessionStart == null) return 0;
  const end = s.sessionEnd ?? (s.phase === 'paused' ? s.phaseStart : now);
  return Math.max(0, (end - s.sessionStart - s.pausedMs) / 1000);
}

export function isLastSet(s: GymState): boolean {
  return s.exercise >= s.program.exercises - 1 && s.set >= s.program.setsPerExercise - 1;
}

/** Nudge times (seconds elapsed in the rest). Short rests get 2, long rests 3; never inside the last 20 s. */
export function nudgeTimes(restSec: number, kind: RestKind): number[] {
  const fractions = kind === 'exercise' ? [0.25, 0.5, 0.75] : [1 / 3, 2 / 3];
  return fractions.map((f) => restSec * f).filter((t) => restSec - t >= 20 && t >= 10);
}

function startCountdown(s: GymState, now: number, resumed: boolean): StepResult {
  const state: GymState = {
    ...s,
    phase: 'countdown',
    phaseStart: now,
    durationSec: COUNTDOWN_SEC,
    restKind: null,
    lastBeepSec: Infinity,
    said10s: false,
    pausedFrom: null,
    resumed,
    sessionStart: s.sessionStart ?? now,
  };
  return { state, effects: [{ type: 'say', id: resumed ? 'gym_resume' : 'gym_countdown' }, { type: 'music', mode: 'rest' }] };
}

function startSet(s: GymState, now: number): StepResult {
  const trackId = s.surpriseTrackId ?? undefined;
  const state: GymState = {
    ...s,
    phase: 'set',
    phaseStart: now,
    durationSec: null,
    restKind: null,
    lastBeepSec: Infinity,
    said10s: false,
    resumed: false,
    surpriseTrackId: null,
  };
  return {
    state,
    effects: [{ type: 'beep', long: true }, { type: 'music', mode: 'set', trackId }, { type: 'say', id: 'gym_set_start' }],
  };
}

function endSet(s: GymState, now: number): StepResult {
  const completedSets = s.completedSets + 1;
  if (isLastSet(s)) {
    return {
      state: { ...s, phase: 'done', completedSets, durationSec: null, phaseStart: now, sessionEnd: now },
      effects: [{ type: 'music', mode: 'rest' }, { type: 'say', id: 'gym_session_done' }],
    };
  }
  const exerciseDone = s.set >= s.program.setsPerExercise - 1;
  const kind: RestKind = exerciseDone ? 'exercise' : 'set';
  const state: GymState = {
    ...s,
    phase: 'rest',
    completedSets,
    exercise: exerciseDone ? s.exercise + 1 : s.exercise,
    set: exerciseDone ? 0 : s.set + 1,
    phaseStart: now,
    durationSec: kind === 'exercise' ? s.program.restBetweenExercisesSec : s.program.restBetweenSetsSec,
    restKind: kind,
    nudgesDone: 0,
    lastBeepSec: Infinity,
    said10s: false,
  };
  return {
    state,
    effects: [{ type: 'music', mode: 'rest' }, { type: 'say', id: exerciseDone ? 'gym_exercise_done' : 'gym_rest_start' }],
  };
}

function tick(s: GymState, now: number): StepResult {
  if (s.phase === 'countdown') {
    const rem = remainingSec(s, now)!;
    if (rem <= 0) return startSet(s, now);
    const sec = Math.ceil(rem);
    if (sec <= COUNTDOWN_BEEP_FROM_SEC && sec < s.lastBeepSec) {
      return { state: { ...s, lastBeepSec: sec }, effects: [{ type: 'beep', long: false }] };
    }
    return { state: s, effects: [] };
  }
  if (s.phase === 'rest') {
    const rem = remainingSec(s, now)!;
    if (rem <= 0) return startSet(s, now);
    const effects: GymEffect[] = [];
    let next = s;
    const sec = Math.ceil(rem);
    if (sec <= REST_BEEP_FROM_SEC) {
      if (!s.said10s) {
        effects.push({ type: 'say', id: 'gym_rest_10s' });
        next = { ...next, said10s: true };
      }
      if (sec < s.lastBeepSec) {
        effects.push({ type: 'beep', long: false });
        next = { ...next, lastBeepSec: sec };
      }
      return { state: next, effects };
    }
    const times = nudgeTimes(s.durationSec ?? 0, s.restKind ?? 'set');
    const el = elapsedSec(s, now);
    if (s.nudgesDone < times.length && el >= times[s.nudgesDone]) {
      // If several were missed (tab in background), say only one and mark all passed.
      let done = s.nudgesDone;
      while (done < times.length && el >= times[done]) done++;
      const id = `gym_rest_nudge_${Math.min(3, done)}`;
      return { state: { ...s, nudgesDone: done }, effects: [{ type: 'say', id }] };
    }
    return { state: s, effects: [] };
  }
  return { state: s, effects: [] };
}

export function step(s: GymState, action: GymAction, now: number): StepResult {
  switch (action.type) {
    case 'tick':
      return tick(s, now);
    case 'go':
      if (s.phase === 'waiting' || s.phase === 'overtime' || s.phase === 'rest') return startCountdown(s, now, false);
      if (s.phase === 'paused') return step(s, { type: 'resume' }, now);
      return { state: s, effects: [] };
    case 'endSet':
      if (s.phase === 'set') return endSet(s, now);
      return { state: s, effects: [] };
    case 'notReady':
      if (s.phase === 'rest') {
        // Rest overrun: the background music simply continues until the next Go.
        return { state: { ...s, phase: 'overtime', durationSec: null }, effects: [] };
      }
      return { state: s, effects: [] };
    case 'pause':
      if (s.phase === 'set' || s.phase === 'rest' || s.phase === 'countdown' || s.phase === 'overtime') {
        return {
          state: { ...s, phase: 'paused', pausedFrom: s.phase, phaseStart: now, durationSec: null },
          effects: [{ type: 'music', mode: 'pause' }, { type: 'say', id: 'gym_pause' }],
        };
      }
      return { state: s, effects: [] };
    case 'resume':
      if (s.phase === 'paused') {
        const pausedMs = s.pausedMs + Math.max(0, now - s.phaseStart);
        return startCountdown({ ...s, pausedMs }, now, true);
      }
      return { state: s, effects: [] };
    case 'setSurprise':
      return { state: { ...s, surpriseTrackId: action.trackId }, effects: [] };
    case 'skipTo': {
      if ((s.phase === 'rest' || s.phase === 'countdown') && s.durationSec != null) {
        const phaseStart = now - (s.durationSec - action.remainingSec) * 1000;
        return {
          state: { ...s, phaseStart, lastBeepSec: Infinity, said10s: action.remainingSec <= REST_BEEP_FROM_SEC ? s.said10s : false },
          effects: [],
        };
      }
      return { state: s, effects: [] };
    }
  }
}

/** The single "earbud button" action: Go when waiting / resting, Fin de série during a set, Pause during the countdown, Reprendre when paused. */
export function primaryAction(s: GymState): GymAction | null {
  switch (s.phase) {
    case 'waiting':
    case 'rest':
    case 'overtime':
      return { type: 'go' };
    case 'set':
      return { type: 'endSet' };
    case 'paused':
      return { type: 'resume' };
    case 'countdown':
      return { type: 'pause' };
    default:
      return null;
  }
}
