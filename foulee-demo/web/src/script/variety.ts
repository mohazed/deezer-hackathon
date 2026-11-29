// Variety for coach lines: random choice among variants, never one of the last few used for the same
// situation, so the coach sounds human instead of looping. Pure and seedable (inject `rng` in tests).

export type Rng = () => number;

/** Small seeded PRNG (mulberry32), for tests and reproducible sessions. */
export function seededRng(seed: number): Rng {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/** Fisher-Yates copy. */
export function shuffled<T>(arr: readonly T[], rng: Rng = Math.random): T[] {
  const out = [...arr];
  for (let i = out.length - 1; i > 0; i--) {
    const j = Math.floor(rng() * (i + 1));
    [out[i], out[j]] = [out[j], out[i]];
  }
  return out;
}

/** `k` distinct random items (all of them, shuffled, when k >= length). */
export function sample<T>(arr: readonly T[], k: number, rng: Rng = Math.random): T[] {
  return shuffled(arr, rng).slice(0, Math.max(0, k));
}

/** How many recent picks are banned for a pool of `n` variants (at most half the pool, so it stays random). */
export const recentWindow = (n: number, memory: number) => Math.max(0, Math.min(memory, Math.floor(n / 2), n - 1));

/**
 * Per-situation picker: each `take(key, n)` returns a random index in [0, n) that is not one of the
 * last `recentWindow(n, memory)` indices returned for that key. `peek` shows the upcoming index without
 * consuming it (the engine needs a line's duration before it plays it).
 */
export class LinePicker {
  private recent = new Map<string, number[]>();
  private upcoming = new Map<string, { n: number; i: number }>();
  private rng: Rng;
  private memory: number;
  constructor(rng: Rng = Math.random, memory = 4) {
    this.rng = rng;
    this.memory = memory;
  }

  peek(key: string, n: number): number {
    if (n <= 1) return 0;
    const u = this.upcoming.get(key);
    if (u && u.n === n) return u.i;
    const banned = new Set((this.recent.get(key) ?? []).slice(-recentWindow(n, this.memory)));
    const free: number[] = [];
    for (let i = 0; i < n; i++) if (!banned.has(i)) free.push(i);
    const i = free[Math.floor(this.rng() * free.length)] ?? 0;
    this.upcoming.set(key, { n, i });
    return i;
  }

  take(key: string, n: number): number {
    const i = this.peek(key, n);
    this.upcoming.delete(key);
    const r = this.recent.get(key) ?? [];
    r.push(i);
    if (r.length > 16) r.shift();
    this.recent.set(key, r);
    return i;
  }

  /** Random item of `arr` for situation `key`, avoiding the recent ones. */
  pick<T>(key: string, arr: readonly T[]): T {
    return arr[this.take(key, arr.length)];
  }
}
