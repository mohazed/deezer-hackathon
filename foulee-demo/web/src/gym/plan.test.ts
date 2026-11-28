import { describe, expect, it } from 'vitest';
import type { ExercisePlan, GymProgram } from '../session/types';
import { type GymEffect, type GymState, gymStats, initGymState, primaryAction, remainingSec, step } from './machine';
import { estimateDurationSec, exerciseSummary, resolvePlan, rowSummary, setLabel, withPlan } from './plan';
import { STORAGE_KEY, TEMPLATES, deleteSavedProgram, loadSavedPrograms, programFromTemplate, saveProgram } from './templates';

const base: GymProgram = { style: 'muscu', exercises: 2, setsPerExercise: 2, restBetweenSetsSec: 90, restBetweenExercisesSec: 180 };
const ex = (p: Partial<ExercisePlan>): ExercisePlan => ({ id: Math.random().toString(36), name: 'X', sets: 1, restAfterSetSec: 60, restAfterExerciseSec: 120, ...p });

function driver(program: GymProgram) {
  let s: GymState = initGymState(program);
  const log: { t: number; e: GymEffect }[] = [];
  const api = {
    get s() {
      return s;
    },
    log,
    act(a: Parameters<typeof step>[1], t: number) {
      const r = step(s, a, t);
      s = r.state;
      r.effects.forEach((e) => log.push({ t, e }));
      return r.effects;
    },
    tickTo(from: number, to: number) {
      for (let t = from; t <= to; t += 100) api.act({ type: 'tick' }, t);
    },
    says: () => log.filter((l) => l.e.type === 'say').map((l) => (l.e as { id: string }).id),
  };
  return api;
}

describe('plan helpers', () => {
  it('legacy program resolves to a plan with the default names', () => {
    const plan = resolvePlan(base);
    expect(plan).toHaveLength(2);
    expect(plan[0]).toMatchObject({ name: 'Développé couché', sets: 2, restAfterSetSec: 90, restAfterExerciseSec: 180 });
    expect(resolvePlan({ ...base, style: 'hyrox', exercises: 1 })[0].name).toBe('SkiErg');
  });

  it('labels: reps × load, ranges, AMRAP, distance, timed', () => {
    expect(setLabel(ex({ reps: 8, loadKg: 60 }))).toBe('8 × 60 kg');
    expect(setLabel(ex({ reps: '8-10', loadKg: 22.5 }))).toBe('8-10 × 22,5 kg');
    expect(setLabel(ex({ reps: 'AMRAP' }))).toBe('AMRAP');
    expect(setLabel(ex({ reps: 12 }))).toBe('12 reps');
    expect(setLabel(ex({ distanceLabel: '1000 m' }))).toBe('1000 m');
    expect(setLabel(ex({ durationSec: 45 }))).toBe('45 s');
    expect(exerciseSummary(ex({ sets: 4, reps: 8, loadKg: 60 }))).toBe('4 séries · 8 × 60 kg');
  });

  it('withPlan keeps the legacy summary fields in sync', () => {
    const p = withPlan(base, [ex({ sets: 4, restAfterSetSec: 120 }), ex({ sets: 2 }), ex({ sets: 3 })]);
    expect(p.exercises).toBe(3);
    expect(p.setsPerExercise).toBe(3);
    expect(p.restBetweenSetsSec).toBe(120);
  });

  it('duration estimate: sets + rests, no rest after the last exercise', () => {
    const plan = [ex({ sets: 2, durationSec: 30, restAfterSetSec: 60, restAfterExerciseSec: 120 }), ex({ sets: 1, durationSec: 30 })];
    // 10 countdown + (2×30 + 60 + 120) + 30
    expect(estimateDurationSec(plan)).toBe(10 + 60 + 60 + 120 + 30);
    const push = resolvePlan(programFromTemplate('push'));
    const min = estimateDurationSec(push) / 60;
    expect(min).toBeGreaterThan(35);
    expect(min).toBeLessThan(90);
    const hyrox = estimateDurationSec(resolvePlan(programFromTemplate('hyrox'))) / 60;
    expect(hyrox).toBeGreaterThan(50);
    expect(hyrox).toBeLessThan(120);
  });
});

describe('templates', () => {
  it('Hyrox standard: 8 × (1 km run + station) in the official order', () => {
    const plan = resolvePlan(programFromTemplate('hyrox'));
    expect(plan).toHaveLength(16);
    expect(plan.filter((e) => e.kind === 'run').every((e) => e.distanceLabel === '1 km')).toBe(true);
    expect(plan.filter((e) => e.kind === 'station').map((e) => e.name)).toEqual([
      'SkiErg',
      'Sled push',
      'Sled pull',
      'Burpee broad jumps',
      'Rowing',
      'Farmers carry',
      'Sandbag lunges',
      'Wall balls',
    ]);
    expect(plan[1].distanceLabel).toBe('1000 m');
    expect(plan[15].reps).toBe(100);
  });

  it('every template builds a valid program with unique ids', () => {
    for (const t of TEMPLATES) {
      const p = programFromTemplate(t.id);
      expect(p.plan!.length).toBeGreaterThan(0);
      expect(new Set(p.plan!.map((e) => e.id)).size).toBe(p.plan!.length);
      expect(p.name).toBe(t.name);
      expect(p.style).toBe(t.style);
    }
  });

  it('saves, replaces by name and deletes programs', () => {
    const mem = new Map<string, string>();
    const kv = { getItem: (k: string) => mem.get(k) ?? null, setItem: (k: string, v: string) => void mem.set(k, v) };
    expect(loadSavedPrograms(kv)).toEqual([]);
    saveProgram('Lundi', programFromTemplate('push'), kv);
    saveProgram('Jeudi', programFromTemplate('legs'), kv);
    let list = saveProgram('lundi', programFromTemplate('pull'), kv);
    expect(list.map((p) => p.name)).toEqual(['lundi', 'Jeudi']);
    expect(list[0].program.plan![0].name).toBe('Tractions');
    list = deleteSavedProgram(list[1].id, kv);
    expect(list.map((p) => p.name)).toEqual(['lundi']);
    mem.set(STORAGE_KEY, 'not json');
    expect(loadSavedPrograms(kv)).toEqual([]);
  });
});

describe('machine with a plan', () => {
  it('uses per-exercise sets and rests', () => {
    const program = withPlan(base, [ex({ name: 'A', sets: 2, restAfterSetSec: 30, restAfterExerciseSec: 200 }), ex({ name: 'B', sets: 1 })]);
    const m = driver(program);
    m.act({ type: 'go' }, 0);
    m.tickTo(0, 10_000);
    expect(m.s.phase).toBe('set');
    m.act({ type: 'endSet' }, 20_000);
    expect(m.s.durationSec).toBe(30);
    m.tickTo(20_000, 50_000);
    expect(m.s.phase).toBe('set');
    m.act({ type: 'endSet' }, 60_000);
    expect(m.s.durationSec).toBe(200);
    expect(m.s.exercise).toBe(1);
    expect(m.says()).toContain('gym_exercise_done');
    m.act({ type: 'go' }, 61_000);
    m.tickTo(61_000, 71_000);
    m.act({ type: 'endSet' }, 80_000);
    expect(m.s.phase).toBe('done');
    const st = gymStats(m.s, 80_000, [1, 2, 2]);
    expect(st).toMatchObject({ setsDone: 3, exercisesDone: 2, completed: true, tracksPlayed: [1, 2] });
    expect(st.perExercise).toEqual([
      { name: 'A', sets: 2, reps: undefined, loadKg: undefined },
      { name: 'B', sets: 1, reps: undefined, loadKg: undefined },
    ]);
    expect(st.durationSec).toBe(80);
  });

  it('timed sets end by themselves with 3 chimes and gym_set_end', () => {
    const m = driver(withPlan(base, [ex({ sets: 2, durationSec: 20, restAfterSetSec: 30 }), ex({})]));
    m.act({ type: 'go' }, 0);
    m.tickTo(0, 10_000);
    expect(m.s.phase).toBe('set');
    expect(remainingSec(m.s, 15_000)).toBeCloseTo(15);
    m.tickTo(10_100, 30_000);
    expect(m.s.phase).toBe('rest');
    const beeps = m.log.filter((l) => l.e.type === 'beep' && l.t > 10_000 && l.t <= 30_000);
    expect(beeps.map((b) => (b.e as { long: boolean }).long)).toEqual([false, false, false, true]);
    expect(m.says()).toContain('gym_set_end');
  });

  it('zero rest (Hyrox run -> station) chains straight into the next set', () => {
    const m = driver(programFromTemplate('hyrox'));
    m.act({ type: 'go' }, 0);
    m.tickTo(0, 10_000);
    expect(m.s.plan[m.s.exercise].kind).toBe('run');
    m.act({ type: 'endSet' }, 300_000);
    expect(m.s.phase).toBe('set');
    expect(m.s.plan[m.s.exercise].name).toBe('SkiErg');
    expect(m.s.completedSets).toBe(1);
  });

  it('per-exercise surprise asks for the surprise track on its first set only', () => {
    const m = driver(withPlan(base, [ex({ sets: 1, restAfterExerciseSec: 30 }), ex({ sets: 2, surprise: true, restAfterSetSec: 30 })]));
    m.act({ type: 'go' }, 0);
    m.tickTo(0, 10_000);
    const music = () => m.log.filter((l) => l.e.type === 'music' && (l.e as { mode: string }).mode === 'set').map((l) => l.e);
    expect(music()[0]).not.toHaveProperty('surprise');
    m.act({ type: 'endSet' }, 20_000);
    m.tickTo(20_000, 50_000);
    expect(music()[1]).toMatchObject({ surprise: true });
    m.act({ type: 'endSet' }, 60_000);
    m.tickTo(60_000, 90_000);
    expect(music()[2]).not.toHaveProperty('surprise');
  });

  it('earbud press during the countdown starts the set now', () => {
    const m = driver(base);
    m.act({ type: 'go' }, 0);
    const a = primaryAction(m.s)!;
    expect(a).toEqual({ type: 'skipCountdown' });
    m.act(a, 2_000);
    expect(m.s.phase).toBe('set');
  });

  it('stats on early exit: not completed, only exercises with sets done', () => {
    const m = driver(base);
    m.act({ type: 'go' }, 0);
    m.tickTo(0, 10_000);
    m.act({ type: 'endSet' }, 40_000);
    const st = gymStats(m.s, 50_000);
    expect(st.completed).toBe(false);
    expect(st.setsDone).toBe(1);
    expect(st.exercisesDone).toBe(0);
    expect(st.perExercise).toHaveLength(1);
  });
});

describe('rowSummary', () => {
  it('reads like the design board rows', () => {
    expect(rowSummary(ex({ sets: 4, reps: 8, loadKg: 60 }))).toBe('4 × 8, 60 kg');
    expect(rowSummary(ex({ sets: 4, reps: 'AMRAP' }))).toBe('4 × AMRAP');
    expect(rowSummary(ex({ sets: 1, distanceLabel: '1000 m' }))).toBe('1000 m');
    expect(rowSummary(ex({ sets: 3, durationSec: 45 }))).toMatch(/^3 × /);
    expect(rowSummary(ex({ sets: 2 }))).toBe('2 séries');
  });
});
