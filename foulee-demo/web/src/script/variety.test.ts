import { describe, expect, it } from 'vitest';
import type { ExercisePlan } from '../session/types';
import { gymScript, PERSONAS, personaFor, phraseVariants, runCoachVariants, runScript, runTargetScript, RUN_VARIANTS_PER_SESSION } from './content';
import { BANKS, type Situation } from './lines';
import { LinePicker, recentWindow, seededRng } from './variety';

const RUN: Situation[] = ['welcome', 'target', 'pace_up', 'pace_down', 'drift_slow', 'drift_fast', 'recup_start', 'recup_end', 'sprint_end', 'km', 'km_goal'];
const GYM: Situation[] = ['countdown', 'set_tail', 'last_set', 'set_end', 'rest_tip', 'ten_s', 'nudge', 'ex_done', 'session_done', 'pause', 'resume'];
const plan: ExercisePlan[] = [
  { id: 'a', name: 'Squat', sets: 4, reps: 5, loadKg: 80, restAfterSetSec: 90, restAfterExerciseSec: 180 },
  { id: 'b', name: 'Développé couché', sets: 4, reps: 8, loadKg: 60, restAfterSetSec: 90, restAfterExerciseSec: 120 },
  { id: 'c', name: 'Rowing barre', sets: 3, reps: 10, loadKg: 50, restAfterSetSec: 60, restAfterExerciseSec: 0 },
];

describe('phrase banks', () => {
  it('has at least 8 distinct, short variants per situation for every style', () => {
    for (const lang of ['fr', 'en'] as const)
      for (const [style, bank] of Object.entries(BANKS[lang])) {
        for (const sit of [...RUN, ...GYM]) {
          const ts = bank![sit];
          expect(new Set(ts).size, `${lang}/${style}/${sit}`).toBeGreaterThanOrEqual(8);
          for (const t of ts) expect(t.replace(/\{\w+\}/g, 'x').split(/\s+/).length, t).toBeLessThanOrEqual(14);
        }
      }
  });

  it('every coach gets many filled variants, no track talk, no leftovers', () => {
    for (const id of Object.keys(PERSONAS)) {
      const p = personaFor(id);
      const v = runCoachVariants(p, 170, { rng: seededRng(1) });
      for (const [k, texts] of Object.entries(v)) {
        expect(texts.length, `${id} ${k}`).toBeGreaterThanOrEqual(8);
        for (const t of texts) expect(t).not.toMatch(/\{|\}|undefined|NaN|, ,|^[\s,.!?]/);
      }
      expect(phraseVariants(p, 'km', { n: 3 }).length).toBeGreaterThanOrEqual(5); // goal-free km lines
      expect(phraseVariants(p, 'km', { n: 3, left: 2, pace: '5 minutes' }).length).toBeGreaterThanOrEqual(8);
      expect(phraseVariants(p, 'drift_slow', { tc: null }).every((t) => !/\d/.test(t))).toBe(true);
      for (const t of phraseVariants(p, 'km', { n: 1 })) expect(t).not.toMatch(/\b1 (kilomètres|kilometres|bornes)\b/);
    }
  });

  it('a coach in the other language falls back to that language bank', () => {
    const en = runCoachVariants(personaFor('mamie', 'en'), null, { rng: seededRng(2) });
    expect(en.recup_start.join(' ')).toMatch(/Recovery|breathe/i);
  });
});

describe('random choice without recent repeats', () => {
  it('never repeats one of the last few picks, and uses the whole pool', () => {
    for (const n of [2, 4, 8, 12]) {
      const pk = new LinePicker(seededRng(n), 4);
      const w = recentWindow(n, 4);
      const seen: number[] = [];
      for (let k = 0; k < 400; k++) {
        const i = pk.take('x', n);
        expect(seen.slice(-w)).not.toContain(i);
        seen.push(i);
      }
      expect(new Set(seen).size).toBe(n);
      // and it is not a fixed rotation
      if (n >= 8) expect(seen.slice(0, n).join()).not.toBe(seen.slice(n, 2 * n).join());
    }
  });

  it('peek shows the upcoming pick without consuming it; keys are independent', () => {
    const pk = new LinePicker(seededRng(7));
    const a = pk.peek('a', 10);
    expect(pk.peek('a', 10)).toBe(a);
    expect(pk.take('a', 10)).toBe(a);
    pk.take('b', 10);
    expect(pk.take('a', 10)).not.toBe(a);
  });

  it('is deterministic for a seed', () => {
    const draw = (seed: number) => {
      const pk = new LinePicker(seededRng(seed));
      return Array.from({ length: 30 }, () => pk.take('s', 9));
    };
    expect(draw(42)).toEqual(draw(42));
    expect(draw(42)).not.toEqual(draw(43));
  });
});

describe('scripts', () => {
  it('renders a bounded random subset per run situation, seeded', () => {
    const goal = { distanceKm: 5, targetMin: 25 };
    const a = runScript('hype-us', [], goal, null, undefined, { rng: seededRng(3) });
    const b = runScript('hype-us', [], goal, null, undefined, { rng: seededRng(3) });
    const c = runScript('hype-us', [], goal, null, undefined, { rng: seededRng(4) });
    expect(a).toEqual(b);
    expect(a.map((l) => l.text)).not.toEqual(c.map((l) => l.text));
    expect(a.filter((l) => l.key.startsWith('recup_start~'))).toHaveLength(RUN_VARIANTS_PER_SESSION);
    // 1 welcome + 7 situations × 4 + 5 km
    expect(a).toHaveLength(1 + 7 * RUN_VARIANTS_PER_SESSION + 5);
    // every situation's first variant comes before any second one
    const first = a.findIndex((l) => l.key.endsWith('~1'));
    expect(a.slice(0, first).filter((l) => l.key.endsWith('~0'))).toHaveLength(7);
    // km lines: distinct phrasing, last one is the goal line
    const kms = a.filter((l) => l.key.startsWith('km_')).map((l) => l.text);
    expect(new Set(kms.map((t) => t.replace(/\d+/g, '#'))).size).toBeGreaterThanOrEqual(4);
    expect(kms[4]).toMatch(/5/);
    const t = runTargetScript('zen', 172, undefined, { rng: seededRng(5) });
    expect(t.filter((l) => l.key.startsWith('run_target_cadence_172~'))).toHaveLength(RUN_VARIANTS_PER_SESSION);
    expect(t.find((l) => l.key === 'run_target_cadence_172~0')?.text).toMatch(/172/);
  });

  it('gym: consecutive set lines do not reuse the same phrasing', () => {
    const s = gymScript('pote-quartier', plan, [], undefined, { rng: seededRng(9) });
    const rests = s.filter((l) => l.key.startsWith('gym_rest_start:')).map((l) => l.text.replace(/\d+|Squat|Développé couché|Rowing barre/g, '#'));
    for (let i = 1; i < rests.length; i++) expect(rests[i]).not.toBe(rests[i - 1]);
    for (const k of ['gym_set_end~3', 'gym_pause~3', 'gym_resume~3']) expect(s.some((l) => l.key === k)).toBe(true);
    for (const l of s) expect(l.text).not.toMatch(/\{|\}|undefined|NaN/);
  });
});
