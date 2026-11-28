import type { RunProgram } from './types';

export const RUN_PROGRAM_LIMITS = {
  groups: 12,
  repeats: 30,
  effortSec: 21600,
  effortKm: 100,
  recoverySec: 1800,
  warmupSec: 3600,
  cooldownSec: 3600,
  speedKmh: 35,
} as const;

export const DEFAULT_RUN_PROGRAM: RunProgram = {
  warmupSec: 0,
  warmupSpeedKmh: 8,
  groups: [{ id: 1, repeats: 1, effortSec: 1800, effortSpeedKmh: 3600 / 345, recoverySec: 0 }], // "À l’aise", 5:45 /km
  cooldownSec: 0,
  cooldownSpeedKmh: 7,
};

const inRange = (n: number, min: number, max: number) => Number.isFinite(n) && n >= min && n <= max;
const intInRange = (n: number, min: number, max: number) => Number.isInteger(n) && inRange(n, min, max);
const validSpeed = (speed: number | undefined, min: number) =>
  speed === undefined || (Number.isFinite(speed) && speed >= min && speed <= RUN_PROGRAM_LIMITS.speedKmh);

export function validRunProgram(program: RunProgram): boolean {
  const limits = RUN_PROGRAM_LIMITS;
  return inRange(program.warmupSec, 0, limits.warmupSec) &&
    inRange(program.cooldownSec, 0, limits.cooldownSec) &&
    (program.warmupSec === 0 || validSpeed(program.warmupSpeedKmh, 0.1)) &&
    (program.cooldownSec === 0 || validSpeed(program.cooldownSpeedKmh, 0.1)) &&
    intInRange(program.groups.length, 1, limits.groups) &&
    program.groups.every((group) =>
      intInRange(group.repeats, 1, limits.repeats) &&
      (group.effortUnit === 'distance'
        ? inRange(group.effortKm ?? 0, 0.01, limits.effortKm)
        : inRange(group.effortSec, 1, limits.effortSec)) &&
      inRange(group.recoverySec, 0, limits.recoverySec) &&
      validSpeed(group.effortSpeedKmh, 0.1),
    );
}

export const RUN_PHASE_LABELS = {
  warmup: 'Échauffement',
  effort: 'Course',
  recovery: 'Récupération',
  cooldown: 'Retour au calme',
} as const;

interface RunPhase {
  kind: keyof typeof RUN_PHASE_LABELS;
  unit: 'time' | 'distance';
  amount: number; // seconds or kilometres
  speedKmh?: number;
  round?: { group: number; repeat: number; total: number };
}

export function runPhases(program: RunProgram): RunPhase[] {
  if (!validRunProgram(program)) return [];
  const phases: RunPhase[] = [];
  const append = (kind: RunPhase['kind'], amount: number, speedKmh?: number, round?: RunPhase['round'], unit: RunPhase['unit'] = 'time') => {
    if (amount > 0) phases.push({ kind, unit, amount, speedKmh, round });
  };
  append('warmup', program.warmupSec, program.warmupSpeedKmh);
  program.groups.forEach((group, i) => {
    for (let repeat = 1; repeat <= group.repeats; repeat++) {
      const round = { group: i + 1, repeat, total: group.repeats };
      if (group.effortUnit === 'distance') append('effort', group.effortKm ?? 0, group.effortSpeedKmh, round, 'distance');
      else append('effort', group.effortSec, group.effortSpeedKmh, round);
      append('recovery', group.recoverySec, undefined, round);
    }
  });
  append('cooldown', program.cooldownSec, program.cooldownSpeedKmh);
  return phases;
}

export function estimatedRunSeconds(phases: RunPhase[]): number {
  return phases.reduce((total, phase) => total + (
    phase.unit === 'time' ? phase.amount : 3600 * phase.amount / (phase.speedKmh ?? 0)
  ), 0);
}

interface RunSample {
  elapsed: number;
  km: number;
}

interface RunProgress {
  index: number;
  start: RunSample;
  sample: RunSample;
}

const origin = { elapsed: 0, km: 0 };
export const INITIAL_RUN_PROGRESS: RunProgress = { index: 0, start: origin, sample: origin };

const phaseMetric = (phase: RunPhase) => phase.unit === 'time' ? 'elapsed' : 'km';

export function phaseProgress(phase: RunPhase, progress: RunProgress): number {
  const metric = phaseMetric(phase);
  return progress.sample[metric] - progress.start[metric];
}

export function advanceRunProgress(phases: RunPhase[], progress: RunProgress, sample: RunSample): RunProgress {
  let { index, start } = progress;
  let previous = progress.sample;
  // Carry the part of the sample after each boundary into the next phase, even when the units change.
  while (index < phases.length) {
    const phase = phases[index];
    const metric = phaseMetric(phase);
    const boundary = start[metric] + phase.amount;
    if (sample[metric] + 1e-9 < boundary) break;
    const delta = sample[metric] - previous[metric];
    const fraction = delta > 0 ? Math.max(0, Math.min(1, (boundary - previous[metric]) / delta)) : 0;
    start = {
      elapsed: previous.elapsed + fraction * (sample.elapsed - previous.elapsed),
      km: previous.km + fraction * (sample.km - previous.km),
      [metric]: boundary,
    };
    previous = start;
    index++;
  }
  return { index, start, sample };
}
