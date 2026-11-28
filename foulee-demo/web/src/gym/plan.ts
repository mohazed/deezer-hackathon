// Pure helpers around the programmed gym session (ExercisePlan[]): resolve a program to a plan,
// labels ("8 × 60 kg"), duration estimate, legacy summary fields. No React, no audio.
import type { ExercisePlan, GymProgram } from '../session/types';

export const DEFAULT_MUSCU_EXERCISES = ['Développé couché', 'Squat', 'Soulevé de terre', 'Tractions', 'Rowing', 'Fentes'];
export const DEFAULT_HYROX_STATIONS = [
  'SkiErg',
  'Sled push',
  'Sled pull',
  'Burpee broad jumps',
  'Rowing',
  'Farmers carry',
  'Sandbag lunges',
  'Wall balls',
];

/** Name suggestions for the editor. */
export const EXERCISE_SUGGESTIONS = [
  'Développé couché',
  'Développé incliné haltères',
  'Développé militaire',
  'Dips',
  'Écarté poulie',
  'Élévations latérales',
  'Extension triceps poulie',
  'Pompes',
  'Tractions',
  'Rowing barre',
  'Rowing haltère',
  'Tirage vertical',
  'Tirage horizontal',
  'Face pull',
  'Curl biceps',
  'Curl marteau',
  'Squat',
  'Front squat',
  'Soulevé de terre',
  'Soulevé de terre roumain',
  'Presse à cuisses',
  'Fentes',
  'Leg curl',
  'Leg extension',
  'Hip thrust',
  'Mollets debout',
  'Gainage',
  'Crunch',
  'Kettlebell swing',
  'Burpees',
  'Run',
  ...DEFAULT_HYROX_STATIONS,
];

let idSeq = 0;
export function newExerciseId(): string {
  idSeq += 1;
  return `ex-${Date.now().toString(36)}-${idSeq}`;
}

/** The plan the session runs: `program.plan` when set, else one built from the legacy fields. */
export function resolvePlan(program: GymProgram): ExercisePlan[] {
  if (program.plan && program.plan.length) return program.plan.map(sanitizeExercise);
  const hyrox = program.style === 'hyrox';
  const own = (program as GymProgram & { exerciseNames?: string[] }).exerciseNames;
  const base = own?.length ? own : hyrox ? DEFAULT_HYROX_STATIONS : DEFAULT_MUSCU_EXERCISES;
  const n = Math.max(1, Math.round(program.exercises) || 1);
  return Array.from({ length: n }, (_, i) => ({
    id: `legacy-${i}`,
    name: base[i] ?? `${hyrox ? 'Station' : 'Exercice'} ${i + 1}`,
    sets: Math.max(1, Math.round(program.setsPerExercise) || 1),
    reps: hyrox ? undefined : 10,
    restAfterSetSec: Math.max(0, program.restBetweenSetsSec),
    restAfterExerciseSec: Math.max(0, program.restBetweenExercisesSec),
    kind: hyrox ? 'station' : 'lift',
  }));
}

export function sanitizeExercise(e: ExercisePlan): ExercisePlan {
  return {
    ...e,
    name: e.name?.trim() || 'Exercice',
    sets: Math.max(1, Math.min(20, Math.round(e.sets) || 1)),
    restAfterSetSec: Math.max(0, Math.round(e.restAfterSetSec) || 0),
    restAfterExerciseSec: Math.max(0, Math.round(e.restAfterExerciseSec) || 0),
    durationSec: e.durationSec != null && e.durationSec > 0 ? Math.round(e.durationSec) : undefined,
    loadKg: e.loadKg != null && e.loadKg > 0 ? e.loadKg : undefined,
  };
}

/** Keeps the legacy summary fields (shown by the entry screen) in sync with a plan. */
export function withPlan(program: GymProgram, plan: ExercisePlan[], extra?: Partial<GymProgram>): GymProgram {
  const p = plan.length ? plan : resolvePlan(program);
  const avgSets = Math.round(p.reduce((a, e) => a + e.sets, 0) / p.length);
  const lifts = p.filter((e) => e.kind !== 'run');
  const first = lifts[0] ?? p[0];
  return {
    ...program,
    ...extra,
    plan: p,
    exercises: lifts.length || p.length,
    setsPerExercise: Math.max(1, avgSets),
    restBetweenSetsSec: first.restAfterSetSec,
    restBetweenExercisesSec: first.restAfterExerciseSec,
  };
}

export function fmtKg(kg: number): string {
  return Number.isInteger(kg) ? `${kg}` : kg.toFixed(1).replace('.', ',');
}

export function fmtDur(sec: number): string {
  const s = Math.max(0, Math.round(sec));
  const m = Math.floor(s / 60);
  const r = s % 60;
  if (m === 0) return `${r} s`;
  return r === 0 ? `${m} min` : `${m} min ${String(r).padStart(2, '0')}`;
}

/** What one set asks for: "8 × 60 kg", "AMRAP · poids du corps", "1000 m", "45 s", "1 km". */
export function setLabel(e: ExercisePlan): string {
  const parts: string[] = [];
  if (e.distanceLabel) parts.push(e.distanceLabel);
  if (e.durationSec) parts.push(fmtDur(e.durationSec));
  const reps = e.reps != null && `${e.reps}`.trim() !== '' ? `${e.reps}`.trim() : null;
  if (reps) {
    const r = /^\d+$/.test(reps) || /^\d+\s*-\s*\d+$/.test(reps) ? reps.replace(/\s+/g, '') : reps;
    parts.push(e.loadKg ? `${r} × ${fmtKg(e.loadKg)} kg` : /^\d/.test(r) ? `${r} reps` : r);
  } else if (e.loadKg) {
    parts.push(`${fmtKg(e.loadKg)} kg`);
  }
  if (!parts.length) return e.kind === 'run' ? 'Course' : 'À ton rythme';
  return parts.join(' · ');
}

/** "4 séries · 8 × 60 kg" (or "1 × 1000 m" for a Hyrox station). */
export function exerciseSummary(e: ExercisePlan): string {
  const word = e.sets > 1 ? 'séries' : 'série';
  return `${e.sets} ${word} · ${setLabel(e)}`;
}

/** Board-style row line: "4 × 8, 60 kg", "3 × 45 s", "1000 m", "4 × AMRAP". */
export function rowSummary(e: ExercisePlan): string {
  const reps = e.reps != null && `${e.reps}`.trim() !== '' ? `${e.reps}`.replace(/\s+/g, '') : null;
  const what = e.distanceLabel ?? (e.durationSec ? fmtDur(e.durationSec) : reps);
  const head = what ? (e.sets > 1 ? `${e.sets} × ${what}` : what) : `${e.sets} ${e.sets > 1 ? 'séries' : 'série'}`;
  return e.loadKg ? `${head}, ${fmtKg(e.loadKg)} kg` : head;
}

/** Rough seconds one set takes (for the duration estimate only). */
export function estimateSetSec(e: ExercisePlan): number {
  if (e.durationSec) return e.durationSec;
  const d = e.distanceLabel ? parseDistanceM(e.distanceLabel) : null;
  if (d != null) {
    if (e.kind === 'run') return Math.round(d * 0.33); // ~5:30 /km
    if (/ski|row/i.test(e.name)) return Math.round(d * 0.25); // ~4 min / 1000 m
    if (/sled/i.test(e.name)) return Math.round(d * 3); // 50 m ~ 2:30
    if (/burpee/i.test(e.name)) return Math.round(d * 3.5);
    if (/lunge|fente/i.test(e.name)) return Math.round(d * 2.4);
    if (/farmer/i.test(e.name)) return Math.round(d * 0.9);
    return Math.round(d * 0.6);
  }
  const reps = e.reps != null ? `${e.reps}` : '';
  if (/amrap/i.test(reps)) return 60;
  const nums = reps.match(/\d+/g)?.map(Number) ?? [];
  if (nums.length) {
    const r = Math.max(...nums);
    return Math.max(15, Math.round(r * (/wall ?ball/i.test(e.name) ? 2.6 : 3.5)));
  }
  return 40;
}

export function parseDistanceM(label: string): number | null {
  const m = label.replace(',', '.').match(/(\d+(?:\.\d+)?)\s*(km|m)\b/i);
  if (!m) return null;
  const v = Number(m[1]);
  return m[2].toLowerCase() === 'km' ? v * 1000 : v;
}

export const COUNTDOWN_ESTIMATE_SEC = 10;

/** Estimated session length in seconds: countdown, sets, rests (no rest after the last exercise). */
export function estimateDurationSec(plan: ExercisePlan[]): number {
  let total = plan.length ? COUNTDOWN_ESTIMATE_SEC : 0;
  plan.forEach((e, i) => {
    total += e.sets * estimateSetSec(e);
    total += Math.max(0, e.sets - 1) * e.restAfterSetSec;
    if (i < plan.length - 1) total += e.restAfterExerciseSec;
  });
  return total;
}

export function totalPlanSets(plan: ExercisePlan[]): number {
  return plan.reduce((a, e) => a + e.sets, 0);
}
