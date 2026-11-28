import { describe, expect, it } from 'vitest';
import type { GymProgram } from '../session/types';
import type { Track } from '../engine/types';
import {
  type GymAction,
  type GymEffect,
  type GymState,
  elapsedSec,
  initGymState,
  nudgeTimes,
  primaryAction,
  remainingSec,
  sessionSec,
  step,
} from './machine';
import { pickNext, restTracks, setTracks, startOffset } from './music';

const P: GymProgram = { style: 'muscu', exercises: 2, setsPerExercise: 2, restBetweenSetsSec: 90, restBetweenExercisesSec: 180 };

/** Tiny driver: applies actions at given times and collects effects. */
function run(program = P) {
  let s: GymState = initGymState(program);
  const log: { t: number; e: GymEffect }[] = [];
  const api = {
    get s() {
      return s;
    },
    log,
    act(a: GymAction, t: number) {
      const r = step(s, a, t);
      s = r.state;
      r.effects.forEach((e) => log.push({ t, e }));
      return r.effects;
    },
    /** Ticks every 100 ms from `from` to `to` (inclusive). */
    tickTo(from: number, to: number) {
      for (let t = from; t <= to; t += 100) api.act({ type: 'tick' }, t);
    },
    says: () => log.filter((l) => l.e.type === 'say').map((l) => (l.e as { id: string }).id),
    beeps: (from = 0, to = Infinity) => log.filter((l) => l.e.type === 'beep' && l.t >= from && l.t <= to),
  };
  return api;
}

describe('gym machine: timings', () => {
  it('waits for Go, then 10 s countdown, then a set with music at full volume', () => {
    const m = run();
    expect(m.s.phase).toBe('waiting');
    m.tickTo(0, 5000);
    expect(m.s.phase).toBe('waiting');
    const e = m.act({ type: 'go' }, 10_000);
    expect(m.s.phase).toBe('countdown');
    expect(e).toContainEqual({ type: 'say', id: 'gym_countdown' });
    m.tickTo(10_000, 19_900);
    expect(m.s.phase).toBe('countdown');
    expect(remainingSec(m.s, 15_000)).toBeCloseTo(5);
    m.act({ type: 'tick' }, 20_000);
    expect(m.s.phase).toBe('set');
    expect(m.log.some((l) => l.e.type === 'music' && l.e.mode === 'set')).toBe(true);
    // 3 short beeps (3, 2, 1) in the countdown + 1 long beep on the start.
    const beeps = m.beeps(10_000, 20_000);
    expect(beeps.map((b) => (b.e as { long: boolean }).long)).toEqual([false, false, false, true]);
  });

  it('rest between sets: calm music, nudges, rest_10s, one beep per second for 10 s, then the set starts', () => {
    const m = run();
    m.act({ type: 'go' }, 0);
    m.tickTo(0, 10_000);
    expect(m.s.phase).toBe('set');
    m.act({ type: 'endSet' }, 40_000);
    expect(m.s.phase).toBe('rest');
    expect(m.s.restKind).toBe('set');
    expect(m.s.durationSec).toBe(90);
    expect(m.s.exercise).toBe(0);
    expect(m.s.set).toBe(1);
    expect(m.log.at(-2)?.e).toEqual({ type: 'music', mode: 'rest' });
    m.tickTo(40_000, 129_900);
    expect(m.s.phase).toBe('rest');
    expect(m.says()).toContain('gym_rest_nudge_1');
    expect(m.says()).toContain('gym_rest_nudge_2');
    expect(m.says()).toContain('gym_rest_10s');
    const shortBeeps = m.beeps(40_000, 129_900);
    expect(shortBeeps).toHaveLength(10);
    // First beep exactly when 10 s are left (t = 40 + 80 s).
    expect(shortBeeps[0].t).toBe(120_000);
    m.act({ type: 'tick' }, 130_000);
    expect(m.s.phase).toBe('set');
    expect(m.log.at(-3)?.e).toEqual({ type: 'beep', long: true });
  });

  it('rest between exercises uses the longer time and 3 nudges', () => {
    const m = run();
    m.act({ type: 'go' }, 0);
    m.tickTo(0, 10_000);
    m.act({ type: 'endSet' }, 20_000); // ex1 set1 -> rest
    m.act({ type: 'go' }, 30_000); // ready early -> countdown
    m.tickTo(30_000, 40_000);
    expect(m.s.phase).toBe('set');
    const e = m.act({ type: 'endSet' }, 60_000); // ex1 set2 -> exercise rest
    expect(e).toContainEqual({ type: 'say', id: 'gym_exercise_done' });
    expect(m.s.restKind).toBe('exercise');
    expect(m.s.durationSec).toBe(180);
    expect(m.s.exercise).toBe(1);
    expect(m.s.set).toBe(0);
    m.tickTo(60_000, 240_000);
    expect(m.says().filter((id) => id.startsWith('gym_rest_nudge'))).toEqual(['gym_rest_nudge_1', 'gym_rest_nudge_2', 'gym_rest_nudge_3']);
    expect(m.s.phase).toBe('set');
  });

  it('nudges never land in the last 20 s', () => {
    expect(nudgeTimes(90, 'set')).toEqual([30, 60]);
    expect(nudgeTimes(30, 'set')).toEqual([10]);
    expect(nudgeTimes(20, 'set')).toEqual([]);
    expect(nudgeTimes(180, 'exercise')).toEqual([45, 90, 135]);
  });
});

describe('gym machine: overtime rest', () => {
  it('"pas prêt" keeps the background music until the next Go, no beeps', () => {
    const m = run();
    m.act({ type: 'go' }, 0);
    m.tickTo(0, 10_000);
    m.act({ type: 'endSet' }, 20_000);
    m.act({ type: 'notReady' }, 50_000);
    expect(m.s.phase).toBe('overtime');
    const before = m.log.length;
    m.tickTo(50_000, 300_000);
    expect(m.s.phase).toBe('overtime');
    expect(m.log.length).toBe(before); // nothing happens: music just continues
    expect(elapsedSec(m.s, 300_000)).toBeCloseTo(280);
    m.act({ type: 'go' }, 300_000);
    expect(m.s.phase).toBe('countdown');
    m.tickTo(300_000, 310_000);
    expect(m.s.phase).toBe('set');
    expect(m.s.set).toBe(1);
  });
});

describe('gym machine: pause / resume', () => {
  it('pause freezes everything, resume goes through a countdown', () => {
    const m = run();
    m.act({ type: 'go' }, 0);
    m.tickTo(0, 10_000);
    m.act({ type: 'endSet' }, 20_000);
    const e = m.act({ type: 'pause' }, 30_000);
    expect(e).toContainEqual({ type: 'music', mode: 'pause' });
    expect(m.s.phase).toBe('paused');
    expect(m.s.pausedFrom).toBe('rest');
    m.tickTo(30_000, 500_000);
    expect(m.s.phase).toBe('paused');
    const r = m.act({ type: 'resume' }, 500_000);
    expect(r).toContainEqual({ type: 'say', id: 'gym_resume' });
    expect(m.s.phase).toBe('countdown');
    m.tickTo(500_000, 510_000);
    expect(m.s.phase).toBe('set');
    // The upcoming set is kept (exercise 1, set 2).
    expect(m.s.exercise).toBe(0);
    expect(m.s.set).toBe(1);
    // Paused time is excluded from the session time: 30 s before pause + 10 s countdown.
    expect(sessionSec(m.s, 510_000)).toBeCloseTo(40);
  });

  it('pausing during a set restarts that set after the countdown', () => {
    const m = run();
    m.act({ type: 'go' }, 0);
    m.tickTo(0, 10_000);
    m.act({ type: 'pause' }, 15_000);
    m.act({ type: 'go' }, 20_000); // Go also resumes
    expect(m.s.phase).toBe('countdown');
    m.tickTo(20_000, 30_000);
    expect(m.s.phase).toBe('set');
    expect(m.s.completedSets).toBe(0);
  });

  it('pause is ignored while waiting', () => {
    const m = run();
    m.act({ type: 'pause' }, 0);
    expect(m.s.phase).toBe('waiting');
  });
});

describe('gym machine: last set', () => {
  it('ends the session after the last set of the last exercise', () => {
    const m = run({ ...P, exercises: 1, setsPerExercise: 1 });
    m.act({ type: 'go' }, 0);
    m.tickTo(0, 10_000);
    const e = m.act({ type: 'endSet' }, 70_000);
    expect(m.s.phase).toBe('done');
    expect(e).toContainEqual({ type: 'say', id: 'gym_session_done' });
    expect(m.s.completedSets).toBe(1);
    expect(sessionSec(m.s, 999_000)).toBeCloseTo(70);
    m.act({ type: 'go' }, 80_000);
    expect(m.s.phase).toBe('done');
  });

  it('full program: 2 exercises x 2 sets', () => {
    const m = run();
    let t = 0;
    for (let i = 0; i < 4; i++) {
      m.act({ type: 'go' }, t);
      m.tickTo(t, t + 10_000);
      expect(m.s.phase).toBe('set');
      t += 30_000;
      m.act({ type: 'endSet' }, t);
      t += 1000;
    }
    expect(m.s.phase).toBe('done');
    expect(m.s.completedSets).toBe(4);
  });
});

describe('gym machine: extras', () => {
  it('surprise track overrides the next set only', () => {
    const m = run();
    m.act({ type: 'setSurprise', trackId: 42 }, 0);
    m.act({ type: 'go' }, 0);
    m.tickTo(0, 10_000);
    expect(m.log.find((l) => l.e.type === 'music' && l.e.mode === 'set')?.e).toEqual({ type: 'music', mode: 'set', trackId: 42 });
    expect(m.s.surpriseTrackId).toBeNull();
  });

  it('skipTo jumps a rest to 12 s left (for filming)', () => {
    const m = run();
    m.act({ type: 'go' }, 0);
    m.tickTo(0, 10_000);
    m.act({ type: 'endSet' }, 20_000);
    m.act({ type: 'skipTo', remainingSec: 12 }, 25_000);
    expect(remainingSec(m.s, 25_000)).toBeCloseTo(12);
    m.tickTo(25_000, 37_000);
    expect(m.s.phase).toBe('set');
    expect(m.beeps(25_000, 36_900)).toHaveLength(10);
  });

  it('primary (earbud) action follows the phase', () => {
    const s = initGymState(P);
    expect(primaryAction(s)).toEqual({ type: 'go' });
    expect(primaryAction({ ...s, phase: 'set' })).toEqual({ type: 'endSet' });
    expect(primaryAction({ ...s, phase: 'paused' })).toEqual({ type: 'resume' });
    expect(primaryAction({ ...s, phase: 'countdown' })).toEqual({ type: 'skipCountdown' });
    expect(primaryAction({ ...s, phase: 'done' })).toBeNull();
  });
});

describe('gym music picking', () => {
  const tr = (id: number, energy: number, calm = false) => ({ id, energy, calm, hookStart: 12, duration: 30 }) as Track;
  const tracks = [tr(1, 0.9), tr(2, 0.2, true), tr(3, 0.6), tr(4, 0.1, true)];
  it('sets use energetic tracks, rest uses calm ones', () => {
    expect(setTracks(tracks).map((t) => t.id)).toEqual([1, 3]);
    expect(restTracks(tracks).map((t) => t.id)).toEqual([2, 4]);
    expect(restTracks([tr(1, 0.9), tr(3, 0.6)]).map((t) => t.id)).toEqual([3, 1]);
  });
  it('round robin avoids repeating the current track', () => {
    const pool = setTracks(tracks);
    expect(pickNext(pool, 0, 1).track?.id).toBe(3);
    expect(pickNext(pool, 5).track?.id).toBe(3);
    expect(pickNext([], 0).track).toBeNull();
  });
  it('sets start on the hook', () => {
    expect(startOffset(tr(1, 1), 'set')).toBe(12);
    expect(startOffset(tr(1, 1), 'rest')).toBe(0);
  });
});
