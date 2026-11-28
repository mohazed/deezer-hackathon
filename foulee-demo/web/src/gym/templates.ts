// Gym program templates (Push / Pull / Legs / Full body / Hyrox) and the user's saved programs (localStorage).
import type { ExercisePlan, GymProgram } from '../session/types';
import { newExerciseId, withPlan } from './plan';

export interface GymTemplate {
  id: string;
  name: string;
  style: GymProgram['style'];
  blurb: string;
  plan: Omit<ExercisePlan, 'id'>[];
}

type Ex = Omit<ExercisePlan, 'id'>;

const lift = (name: string, sets: number, reps: number | string, loadKg: number | undefined, rest: number, restEx = 150, extra: Partial<Ex> = {}): Ex => ({
  name,
  sets,
  reps,
  loadKg,
  restAfterSetSec: rest,
  restAfterExerciseSec: restEx,
  kind: 'lift',
  ...extra,
});

const run = (distanceLabel: string): Ex => ({
  name: 'Run',
  sets: 1,
  distanceLabel,
  restAfterSetSec: 0,
  restAfterExerciseSec: 0,
  kind: 'run',
  notes: 'Course, tu appuies sur Fin en arrivant à la station',
});

const station = (name: string, distanceLabel: string | undefined, extra: Partial<Ex> = {}): Ex => ({
  name,
  sets: 1,
  distanceLabel,
  restAfterSetSec: 0,
  restAfterExerciseSec: 0,
  kind: 'station',
  ...extra,
});

/** Official Hyrox order: 8 × (1 km run + station). */
const HYROX_STATIONS: Ex[] = [
  station('SkiErg', '1000 m'),
  station('Sled push', '50 m', { loadKg: 152 }),
  station('Sled pull', '50 m', { loadKg: 103 }),
  station('Burpee broad jumps', '80 m'),
  station('Rowing', '1000 m'),
  station('Farmers carry', '200 m', { loadKg: 48, notes: '2 × 24 kg' }),
  station('Sandbag lunges', '100 m', { loadKg: 20 }),
  station('Wall balls', undefined, { reps: 100, loadKg: 6 }),
];

export const TEMPLATES: GymTemplate[] = [
  {
    id: 'push',
    name: 'Push',
    style: 'muscu',
    blurb: 'Pecs, épaules, triceps',
    plan: [
      lift('Développé couché', 4, 8, 60, 120, 180),
      lift('Développé incliné haltères', 3, 10, 22, 90),
      lift('Développé militaire', 3, 8, 40, 90),
      lift('Élévations latérales', 3, 12, 10, 60, 120),
      lift('Dips', 3, 'AMRAP', undefined, 90),
      lift('Extension triceps poulie', 3, 12, 25, 60),
    ],
  },
  {
    id: 'pull',
    name: 'Pull',
    style: 'muscu',
    blurb: 'Dos, biceps',
    plan: [
      lift('Tractions', 4, '6-8', undefined, 120, 180),
      lift('Rowing barre', 4, 8, 60, 90),
      lift('Tirage vertical', 3, 10, 55, 90),
      lift('Face pull', 3, 15, 20, 60, 120),
      lift('Curl biceps', 3, 10, 12, 60),
      lift('Curl marteau', 3, 12, 14, 60),
    ],
  },
  {
    id: 'legs',
    name: 'Legs',
    style: 'muscu',
    blurb: 'Quadris, ischios, fessiers',
    plan: [
      lift('Squat', 5, 5, 80, 180, 210),
      lift('Soulevé de terre roumain', 4, 8, 70, 120),
      lift('Presse à cuisses', 3, 10, 140, 90),
      lift('Fentes', 3, 10, 16, 90),
      lift('Leg curl', 3, 12, 40, 60, 120),
      lift('Mollets debout', 4, 15, 60, 45),
    ],
  },
  {
    id: 'fullbody',
    name: 'Full body débutant',
    style: 'muscu',
    blurb: '3 × 10 partout, charges légères',
    plan: [
      lift('Squat', 3, 10, 40, 90, 120),
      lift('Pompes', 3, 10, undefined, 75, 120),
      lift('Rowing haltère', 3, 10, 16, 75, 120),
      lift('Développé militaire', 3, 10, 20, 75, 120),
      lift('Hip thrust', 3, 12, 40, 75, 120),
      lift('Gainage', 3, '', undefined, 45, 120, { durationSec: 45 }),
    ],
  },
  {
    id: 'hyrox',
    name: 'Hyrox standard',
    style: 'hyrox',
    blurb: '8 × (1 km de course + 1 station)',
    plan: HYROX_STATIONS.flatMap((s) => [run('1 km'), s]),
  },
  {
    id: 'hyrox-short',
    name: 'Hyrox simulation courte',
    style: 'hyrox',
    blurb: '4 × (500 m + station chronométrée 90 s)',
    plan: [
      run('500 m'),
      station('SkiErg', '500 m', { durationSec: 90 }),
      run('500 m'),
      station('Burpee broad jumps', '40 m', { durationSec: 90 }),
      run('500 m'),
      station('Rowing', '500 m', { durationSec: 90 }),
      run('500 m'),
      station('Wall balls', undefined, { reps: 50, loadKg: 6, durationSec: 90 }),
    ],
  },
  {
    id: 'custom',
    name: 'Ma séance',
    style: 'muscu',
    blurb: 'Pars de zéro, ajoute tes exercices',
    plan: [lift('Développé couché', 4, 10, 50, 90, 180)],
  },
];

export function withIds(plan: Omit<ExercisePlan, 'id'>[]): ExercisePlan[] {
  return plan.map((e) => ({ ...e, id: newExerciseId() }));
}

/** A fresh program from a template (new ids, legacy summary fields filled). */
export function programFromTemplate(id: string): GymProgram {
  const t = TEMPLATES.find((x) => x.id === id) ?? TEMPLATES[0];
  const base: GymProgram = { style: t.style, exercises: 1, setsPerExercise: 1, restBetweenSetsSec: 90, restBetweenExercisesSec: 180 };
  return withPlan(base, withIds(t.plan), { name: t.name, templateId: t.id, style: t.style });
}

/* ---------- Saved programs ---------- */

export interface SavedProgram {
  id: string;
  name: string;
  savedAt: number;
  program: GymProgram;
}

export const STORAGE_KEY = 'foulee.gym.programs.v1';

type KV = Pick<Storage, 'getItem' | 'setItem'>;

function store(): KV | null {
  try {
    return typeof localStorage !== 'undefined' ? localStorage : null;
  } catch {
    return null;
  }
}

export function loadSavedPrograms(kv: KV | null = store()): SavedProgram[] {
  if (!kv) return [];
  try {
    const raw = kv.getItem(STORAGE_KEY);
    const list = raw ? (JSON.parse(raw) as SavedProgram[]) : [];
    return Array.isArray(list) ? list.filter((p) => p && p.name && p.program && Array.isArray(p.program.plan)) : [];
  } catch {
    return [];
  }
}

function write(list: SavedProgram[], kv: KV | null): void {
  if (!kv) return;
  try {
    kv.setItem(STORAGE_KEY, JSON.stringify(list));
  } catch {
    /* quota / private mode */
  }
}

/** Saves (or replaces, same name ignoring case) a program; newest first. */
export function saveProgram(name: string, program: GymProgram, kv: KV | null = store()): SavedProgram[] {
  const clean = name.trim() || 'Ma séance';
  const list = loadSavedPrograms(kv).filter((p) => p.name.toLowerCase() !== clean.toLowerCase());
  const entry: SavedProgram = {
    id: `saved-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 7)}`,
    name: clean,
    savedAt: Date.now(),
    program: { ...program, name: clean, templateId: undefined },
  };
  const next = [entry, ...list].slice(0, 20);
  write(next, kv);
  return next;
}

export function deleteSavedProgram(id: string, kv: KV | null = store()): SavedProgram[] {
  const next = loadSavedPrograms(kv).filter((p) => p.id !== id);
  write(next, kv);
  return next;
}
