// Gym / Hyrox summary helpers (lane D). GymSession.onExit(stats) comes from lane C; its exact shape may vary,
// so normalizeGymStats() accepts several field names and falls back to the program.
import type { Track } from '../engine/types';

export interface GymExerciseStat {
  name: string;
  setsDone: number;
  setsPlanned: number;
  /** Reps per set as planned: 10, '8-10', 'AMRAP', or a timed / distance label. */
  reps: number | string | null;
  kg: number | null;
}

export interface GymSummary {
  style: 'muscu' | 'hyrox';
  /** true = the user reached the end of the program, false = left early, null = unknown. */
  completed: boolean | null;
  setsDone: number | null;
  setsPlanned: number;
  exercisesDone: number | null;
  exercises: GymExerciseStat[];
  /** sets × reps × kg, null when no loads were entered. */
  volumeKg: number | null;
  tracksPlayed: Track[];
  durationSec: number | null;
}

/** Minimal view of an ExercisePlan (session/types.ts) used as the baseline. */
export interface PlanItem {
  name: string;
  sets: number;
  reps?: number | string;
  loadKg?: number;
  durationSec?: number;
  distanceLabel?: string;
}

type Obj = Record<string, unknown>;
const num = (v: unknown): number | null => (typeof v === 'number' && Number.isFinite(v) ? v : null);
const first = (o: Obj, keys: string[]): unknown => keys.map((k) => o[k]).find((v) => v !== undefined);

export function styleLabel(style: 'muscu' | 'hyrox'): string {
  return style === 'hyrox' ? 'Hyrox' : 'muscu';
}

/** Numeric reps for volume: 10 -> 10, '8-10' -> 9, 'AMRAP' / labels -> null. */
export function repsValue(r: number | string | null | undefined): number | null {
  if (typeof r === 'number') return r > 0 ? r : null;
  if (typeof r !== 'string') return null;
  const m = r.match(/^\s*(\d+)\s*(?:[-–à]\s*(\d+))?\s*$/);
  if (!m) return null;
  return m[2] ? (Number(m[1]) + Number(m[2])) / 2 : Number(m[1]);
}

export function volumeOf(exs: GymExerciseStat[]): number | null {
  let v = 0;
  let any = false;
  for (const e of exs) {
    const r = repsValue(e.reps);
    if (r && e.kg) {
      v += e.setsDone * r * e.kg;
      any = true;
    }
  }
  return any ? Math.round(v) : null;
}

function planReps(p: PlanItem): number | string | null {
  if (p.reps != null) return p.reps;
  if (p.durationSec) return `${p.durationSec} s`;
  if (p.distanceLabel) return p.distanceLabel;
  return null;
}

/**
 * Tolerant reader for lane C's onExit payload (gym/machine.ts GymStats: durationSec, setsDone, exercisesDone,
 * tracksPlayed: number[], perExercise: {name, sets, reps?, loadKg?}[] (only exercises with sets > 0), completed).
 * `plan` = resolved program plan: every exercise is listed, done sets overlaid from perExercise.
 */
export function normalizeGymStats(raw: unknown, plan: PlanItem[], style: 'muscu' | 'hyrox', pool: Track[]): GymSummary {
  const o: Obj = raw && typeof raw === 'object' ? (raw as Obj) : {};
  const setsPlanned = Math.max(1, plan.reduce((a, p) => a + Math.max(1, p.sets), 0));
  const setsDone = num(first(o, ['setsDone', 'completedSets']));
  const completedRaw = first(o, ['completed', 'done', 'finished']);
  const completed =
    typeof completedRaw === 'boolean' ? completedRaw : setsDone !== null ? setsDone >= setsPlanned : null;

  const byId = new Map(pool.map((t) => [t.id, t]));
  const trRaw = first(o, ['tracksPlayed', 'tracks', 'played']);
  const tracksPlayed: Track[] = Array.isArray(trRaw)
    ? trRaw
        .map((x) => (typeof x === 'number' ? byId.get(x) : x && typeof x === 'object' && 'id' in x ? (byId.get((x as Track).id) ?? (x as Track)) : undefined))
        .filter((t): t is Track => !!t && typeof t.title === 'string')
    : [];

  const exRaw = first(o, ['perExercise', 'exercises', 'exerciseStats']);
  const reported: Obj[] = Array.isArray(exRaw) ? (exRaw.filter((e) => e && typeof e === 'object') as Obj[]) : [];
  const used = new Set<number>();
  const exercises: GymExerciseStat[] = plan.map((p) => {
    const k = reported.findIndex((e, j) => !used.has(j) && String(e.name ?? '') === p.name);
    const r = k >= 0 ? reported[k] : null;
    if (k >= 0) used.add(k);
    const repsR = r ? first(r, ['reps', 'repetitions']) : undefined;
    return {
      name: p.name,
      setsDone: r ? (num(first(r, ['sets', 'setsDone', 'completedSets'])) ?? 0) : 0,
      setsPlanned: Math.max(1, p.sets),
      reps: typeof repsR === 'number' || typeof repsR === 'string' ? repsR : planReps(p),
      kg: (r ? num(first(r, ['loadKg', 'kg', 'weightKg', 'load'])) : null) ?? num(p.loadKg),
    };
  });
  // Reported exercises not in the plan (renamed mid-session): append them.
  reported.forEach((r, j) => {
    if (used.has(j)) return;
    const repsR = first(r, ['reps']);
    const sets = num(first(r, ['sets', 'setsDone'])) ?? 0;
    exercises.push({
      name: String(r.name ?? `Exercice ${exercises.length + 1}`),
      setsDone: sets,
      setsPlanned: Math.max(1, sets),
      reps: typeof repsR === 'number' || typeof repsR === 'string' ? repsR : null,
      kg: num(first(r, ['loadKg', 'kg'])),
    });
  });
  // No per-exercise report but a set count: fill sets in plan order.
  if (!reported.length && setsDone) {
    let left = setsDone;
    for (const e of exercises) {
      e.setsDone = Math.min(e.setsPlanned, left);
      left -= e.setsDone;
    }
  }
  const exercisesDone =
    num(first(o, ['exercisesDone', 'completedExercises'])) ??
    (setsDone !== null || reported.length ? exercises.filter((e) => e.setsDone >= e.setsPlanned).length : null);
  const st = first(o, ['style']);

  return {
    style: st === 'hyrox' || st === 'muscu' ? st : style,
    completed,
    setsDone,
    setsPlanned,
    exercisesDone,
    exercises,
    volumeKg: num(first(o, ['volumeKg', 'volume'])) ?? volumeOf(exercises),
    tracksPlayed,
    durationSec: num(first(o, ['durationSec', 'elapsedSec'])),
  };
}

/** Kicker + title for the summary header. */
export function gymHeadline(g: GymSummary): { kicker: string; title: string } {
  const what = g.style === 'hyrox' ? 'Séance Hyrox' : 'Séance muscu';
  if (g.completed === null) return { kicker: what, title: 'Bien joué !' };
  if (g.completed === false) return { kicker: `${what} interrompue`, title: g.setsDone ? 'Bien tenté !' : 'À la prochaine !' };
  return { kicker: `${what} terminée`, title: 'Bien joué !' };
}
