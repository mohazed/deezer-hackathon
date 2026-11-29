// Pure state machine for the Muscu / Hyrox session (plan v3, section 3).
// No timers, no audio: the UI calls step(state, action, nowMs) and plays the returned effects.
//
//   waiting --go--> countdown(10 s) --> set --endSet | timed set ends--> rest --(10 s left: beeps)--> set
//   rest of 0 s (Hyrox run -> station) chains straight into the next set.
//   The program runs from its plan (ExercisePlan[], per-exercise sets / rest / timed sets), see plan.ts.
//                                                       rest --notReady--> overtime --go--> countdown
//   set | rest | countdown | overtime --pause--> paused --resume--> countdown
//   last set of last exercise --endSet--> done
import type { ExercisePlan, GymProgram } from '../session/types';
import { resolvePlan, totalPlanSets } from './plan';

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
  /** Resolved plan (program.plan, or one built from the legacy fields). */
  plan: ExercisePlan[];
  /** Sets done per exercise (same order as plan). */
  doneByExercise: number[];
  /** 0-based index of the current set's exercise (during rest: the upcoming one). */
  exercise: number;
  /** 0-based index of the current set within its exercise (during rest: the upcoming one). */
  set: number;
  /** ms timestamp when the current phase started (for paused: when pause began). */
  phaseStart: number;
  /** Length of the timed phase in seconds (countdown / rest / timed set), else null. */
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
  /** Earbud press during the countdown: start the set now. */
  | { type: 'skipCountdown' }
  | { type: 'tick' }
  | { type: 'setSurprise'; trackId: number | null }
  /** Debug for filming: jump the running rest/countdown to `remainingSec` left. */
  | { type: 'skipTo'; remainingSec: number };

export type GymEffect =
  | { type: 'say'; id: string }
  | { type: 'beep'; long: boolean }
  /** `surprise`: this set should play the "chanson surprise" (the UI picks the track). */
  | { type: 'music'; mode: 'set' | 'rest' | 'pause' | 'stop'; trackId?: number; surprise?: boolean };

export interface StepResult {
  state: GymState;
  effects: GymEffect[];
}

export function totalSets(p: GymProgram): number {
  return totalPlanSets(resolvePlan(p));
}

export function initGymState(program: GymProgram): GymState {
  const plan = resolvePlan(program);
  return {
    phase: 'waiting',
    program,
    plan,
    doneByExercise: plan.map(() => 0),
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

/** Seconds left in a timed phase (countdown / rest / timed set), else null. */
export function remainingSec(s: GymState, now: number): number | null {
  if (s.durationSec == null) return null;
  if (s.phase !== 'countdown' && s.phase !== 'rest' && s.phase !== 'set') return null;
  return Math.max(0, s.durationSec - elapsedSec(s, now));
}

/** Seconds elapsed since the session started, excluding pauses. */
export function sessionSec(s: GymState, now: number): number {
  if (s.sessionStart == null) return 0;
  const end = s.sessionEnd ?? (s.phase === 'paused' ? s.phaseStart : now);
  return Math.max(0, (end - s.sessionStart - s.pausedMs) / 1000);
}

/** The exercise at index i (clamped). */
export function exerciseAt(s: GymState, i = s.exercise): ExercisePlan {
  return s.plan[Math.max(0, Math.min(i, s.plan.length - 1))];
}

export function setsOf(s: GymState, i = s.exercise): number {
  return exerciseAt(s, i).sets;
}

export function isLastSet(s: GymState): boolean {
  return s.exercise >= s.plan.length - 1 && s.set >= setsOf(s) - 1;
}

/** Stats reported to the app when the session ends or is left. */
export interface GymStats {
  durationSec: number;
  setsDone: number;
  exercisesDone: number;
  tracksPlayed: number[];
  perExercise: { name: string; sets: number; reps?: number | string; loadKg?: number }[];
  completed: boolean;
}

export function gymStats(s: GymState, now: number, tracksPlayed: number[] = []): GymStats {
  return {
    durationSec: Math.round(sessionSec(s, now)),
    setsDone: s.completedSets,
    exercisesDone: s.plan.filter((e, i) => (s.doneByExercise[i] ?? 0) >= e.sets).length,
    tracksPlayed: [...new Set(tracksPlayed)],
    perExercise: s.plan
      .map((e, i) => ({ name: e.name, sets: s.doneByExercise[i] ?? 0, reps: e.reps, loadKg: e.loadKg }))
      .filter((e) => e.sets > 0),
    completed: s.phase === 'done',
  };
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
  const cur = exerciseAt(s);
  const surprise = trackId == null && !!cur.surprise && s.set === 0;
  const state: GymState = {
    ...s,
    phase: 'set',
    phaseStart: now,
    durationSec: cur.durationSec && cur.durationSec > 0 ? cur.durationSec : null,
    restKind: null,
    lastBeepSec: Infinity,
    said10s: false,
    resumed: false,
    surpriseTrackId: null,
  };
  return {
    state,
    effects: [
      { type: 'beep', long: true },
      surprise ? { type: 'music', mode: 'set', surprise: true } : { type: 'music', mode: 'set', trackId },
      { type: 'say', id: 'gym_set_start' },
    ],
  };
}

/** Ends the running set. `timed`: the set's own timer ran out (we say gym_set_end). */
function endSet(s: GymState, now: number, timed = false): StepResult {
  const completedSets = s.completedSets + 1;
  const doneByExercise = s.doneByExercise.map((n, i) => (i === s.exercise ? n + 1 : n));
  if (isLastSet(s)) {
    return {
      state: { ...s, phase: 'done', completedSets, doneByExercise, durationSec: null, phaseStart: now, sessionEnd: now },
      effects: [{ type: 'beep', long: true }, { type: 'music', mode: 'rest' }, { type: 'say', id: 'gym_session_done' }],
    };
  }
  const cur = exerciseAt(s);
  const exerciseDone = s.set >= cur.sets - 1;
  const kind: RestKind = exerciseDone ? 'exercise' : 'set';
  const restSec = exerciseDone ? cur.restAfterExerciseSec : cur.restAfterSetSec;
  const advanced: GymState = {
    ...s,
    completedSets,
    doneByExercise,
    exercise: exerciseDone ? s.exercise + 1 : s.exercise,
    set: exerciseDone ? 0 : s.set + 1,
  };
  if (restSec <= 0) {
    // No rest (Hyrox: run -> station -> run): chain straight into the next set.
    return startSet(advanced, now);
  }
  const state: GymState = {
    ...advanced,
    phase: 'rest',
    phaseStart: now,
    durationSec: restSec,
    restKind: kind,
    nudgesDone: 0,
    lastBeepSec: Infinity,
    said10s: false,
  };
  // Voice: exercise done > timed set end > alternate "set end" / "rest start" so it doesn't repeat.
  const line = exerciseDone ? 'gym_exercise_done' : timed || completedSets % 2 === 0 ? 'gym_set_end' : 'gym_rest_start';
  const effects: GymEffect[] = [{ type: 'music', mode: 'rest' }, { type: 'say', id: line }];
  if (timed) effects.unshift({ type: 'beep', long: true });
  return { state, effects };
}

function tick(s: GymState, now: number): StepResult {
  if (s.phase === 'set' && s.durationSec != null) {
    const rem = remainingSec(s, now)!;
    if (rem <= 0) return endSet(s, now, true);
    const sec = Math.ceil(rem);
    if (sec <= COUNTDOWN_BEEP_FROM_SEC && sec < s.lastBeepSec) {
      return { state: { ...s, lastBeepSec: sec }, effects: [{ type: 'beep', long: false }] };
    }
    return { state: s, effects: [] };
  }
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
    case 'skipCountdown':
      if (s.phase === 'countdown') return startSet(s, now);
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
      if ((s.phase === 'rest' || s.phase === 'countdown' || s.phase === 'set') && s.durationSec != null) {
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

/** The single "earbud button" action: Go when waiting / resting, Fin de série during a set, start now during the countdown, Reprendre when paused. */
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
      return { type: 'skipCountdown' };
    default:
      return null;
  }
}
