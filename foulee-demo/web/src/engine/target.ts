// Run-goal target cadence helpers (pure, unit-tested in target.test.ts).

/** Cadences that have a dedicated `run_target_cadence_<n>` voice line. */
export const TARGET_LINE_CADENCES = [150, 155, 160, 165, 170, 175, 180, 185, 190, 195] as const;

/** Clamp a target cadence to the slider range (120–200 spm), null stays null. */
export function normalizeTarget(spm: number | null | undefined): number | null {
  if (spm == null || !Number.isFinite(spm) || spm <= 0) return null;
  return Math.round(Math.min(200, Math.max(120, spm)));
}

/**
 * Voice line to announce a target cadence: the nearest `run_target_cadence_<n>` that exists,
 * else the generic `run_target_cadence`, else null.
 */
export function targetLineId(spm: number, has: (id: string) => boolean): string | null {
  let best: string | null = null;
  let bestErr = Infinity;
  for (const n of TARGET_LINE_CADENCES) {
    const id = `run_target_cadence_${n}`;
    const err = Math.abs(n - spm);
    if (has(id) && err < bestErr) {
      best = id;
      bestErr = err;
    }
  }
  if (best) return best;
  return has('run_target_cadence') ? 'run_target_cadence' : null;
}
