import { describe, expect, it } from 'vitest';
import { advanceRunProgress, estimatedRunSeconds, INITIAL_RUN_PROGRESS, phaseProgress, runPhases, validRunProgram } from './runProgram';

describe('run intervals', () => {
  it('lays out timed groups in order, omitting zero-length phases', () => {
    const phases = runPhases({
      warmupSec: 20,
      groups: [
        { id: 4, repeats: 2, effortSec: 10, effortSpeedKmh: 12.5, recoverySec: 5 },
        { id: 9, repeats: 1, effortSec: 8, effortSpeedKmh: 10, recoverySec: 0 },
      ],
      cooldownSec: 12,
    });
    expect(phases.map(({ kind, unit, amount }) => [kind, unit, amount])).toEqual([
      ['warmup', 'time', 20], ['effort', 'time', 10], ['recovery', 'time', 5],
      ['effort', 'time', 10], ['recovery', 'time', 5], ['effort', 'time', 8], ['cooldown', 'time', 12],
    ]);
    expect(phases[3].round).toEqual({ group: 1, repeat: 2, total: 2 });
    expect(phases[5].round).toEqual({ group: 2, repeat: 1, total: 1 });
    expect(phases.slice(1, 6).map(({ speedKmh }) => speedKmh)).toEqual([12.5, undefined, 12.5, undefined, 10]);
  });

  it('rejects an incomplete group before building the workout', () => {
    const program = { warmupSec: 0, groups: [{ id: 1, repeats: 3, effortSec: 0, recoverySec: 30 }], cooldownSec: 0 };
    expect(validRunProgram(program)).toBe(false);
    expect(runPhases(program)).toEqual([]);
  });

  it('accepts a continuous run and requires a positive speed when a running target is set', () => {
    const group = { id: 1, repeats: 1, effortSec: 2400, recoverySec: 0 };
    const program = { warmupSec: 0, groups: [group], cooldownSec: 0 };
    expect(runPhases(program)).toMatchObject([{ kind: 'effort', unit: 'time', amount: 2400 }]);
    expect(validRunProgram({ ...program, groups: [{ ...group, effortSpeedKmh: 0 }] })).toBe(false);
  });

  it('advances distance blocks by distance covered and carries sample overshoot into recovery', () => {
    const phases = runPhases({
      warmupSec: 10,
      groups: [{ id: 1, repeats: 2, effortUnit: 'distance', effortSec: 0, effortKm: 0.1, effortSpeedKmh: 12, recoverySec: 5 }],
      cooldownSec: 0,
    });
    expect(estimatedRunSeconds(phases)).toBe(80);
    const warmup = advanceRunProgress(phases, INITIAL_RUN_PROGRESS, { elapsed: 10, km: 0.02 });
    expect(warmup.index).toBe(1);
    const stillRunning = advanceRunProgress(phases, warmup, { elapsed: 60, km: 0.07 });
    expect(stillRunning.index).toBe(1);
    const recovery = advanceRunProgress(phases, stillRunning, { elapsed: 66, km: 0.13 });
    expect(recovery.index).toBe(2);
    expect(phaseProgress(phases[2], recovery)).toBeCloseTo(1);
    const next = advanceRunProgress(phases, recovery, { elapsed: 71, km: 0.15 });
    expect(next.index).toBe(3);
    expect(phaseProgress(phases[3], next)).toBeCloseTo(0.004);
  });
});
