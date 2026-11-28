import { describe, expect, it } from 'vitest';
import { DEFAULT_GYM_PROGRAM, initGymState, step } from '../machine';
import { autoPage, coachInitials, exerciseNames, statePage, tapTarget } from './pages';

describe('gym stories', () => {
  it('follows the machine state', () => {
    let s = initGymState(DEFAULT_GYM_PROGRAM);
    expect(autoPage(s, 0, false)).toBe(1);
    s = step(s, { type: 'go' }, 0).state; // countdown
    expect(autoPage(s, 1000, false)).toBe(1);
    expect(autoPage(s, 1000, true)).toBe(5);
    s = step(s, { type: 'tick' }, 10_500).state; // set
    expect(s.phase).toBe('set');
    expect(autoPage(s, 11_000, false)).toBe(2);
    s = step(s, { type: 'endSet' }, 20_000).state; // rest 90 s
    expect(autoPage(s, 21_000, false)).toBe(3);
    expect(autoPage(s, 20_000 + 81_000, false)).toBe(4);
    const paused = step(s, { type: 'pause' }, 30_000).state;
    expect(statePage(paused, 31_000)).toBe(3);
    const over = step(s, { type: 'notReady' }, 30_000).state;
    expect(autoPage(over, 200_000, false)).toBe(3);
  });

  it('taps: left third back, right forward, clamped', () => {
    expect(tapTarget(2, 10, 390)).toBe(1);
    expect(tapTarget(1, 10, 390)).toBe(1);
    expect(tapTarget(2, 300, 390)).toBe(3);
    expect(tapTarget(5, 300, 390)).toBe(5);
  });

  it('names exercises from the default lists', () => {
    expect(exerciseNames({ ...DEFAULT_GYM_PROGRAM, exercises: 2 })).toEqual(['Développé couché', 'Squat']);
    expect(exerciseNames({ ...DEFAULT_GYM_PROGRAM, style: 'hyrox', exercises: 1 })).toEqual(['SkiErg']);
    expect(exerciseNames({ ...DEFAULT_GYM_PROGRAM, exercises: 7 })[6]).toBe('Exercice 7');
    expect(coachInitials('La grande sœur')).toBe('GS');
  });
});
