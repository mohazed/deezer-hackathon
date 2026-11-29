// Run summary helpers (lane D): cadence over time, per-track cadence lift, top artist, target hit.
// Pure functions, tested in stats.test.ts. Samples come from useRunRecorder (1 Hz engine snapshots).
import type { Track } from '../engine/types';

export interface RunSample {
  /** Seconds since the recorder started. */
  t: number;
  /** Runner cadence (steps/min). */
  pace: number;
  trackId: number | null;
  mode: 'run' | 'recup' | 'sprint';
}

export interface TrackSegment {
  trackId: number;
  start: number;
  end: number;
  /** Mean cadence over the segment. */
  during: number;
  /** Cadence when the track came in (mean of the samples just before it, or its first samples). */
  before: number;
}

export interface TrackLift {
  track: Track;
  before: number;
  during: number;
  /** during - before, steps/min */
  lift: number;
  /** lift / before, e.g. 0.05 = +5 % */
  liftPct: number;
  seconds: number;
}

const mean = (xs: number[]) => (xs.length ? xs.reduce((a, b) => a + b, 0) / xs.length : 0);

/** Keeps at most `max` points, averaging buckets (for the sparkline). */
export function downsample(samples: RunSample[], max = 60): { t: number; pace: number }[] {
  if (samples.length <= max) return samples.map((s) => ({ t: s.t, pace: s.pace }));
  const out: { t: number; pace: number }[] = [];
  const size = samples.length / max;
  for (let i = 0; i < max; i++) {
    const b = samples.slice(Math.floor(i * size), Math.floor((i + 1) * size));
    if (b.length) out.push({ t: mean(b.map((s) => s.t)), pace: mean(b.map((s) => s.pace)) });
  }
  return out;
}

/** Contiguous runs of the same track. `lookback` samples before a change give the "before" cadence. */
export function trackSegments(samples: RunSample[], lookback = 5): TrackSegment[] {
  const segs: TrackSegment[] = [];
  let i = 0;
  while (i < samples.length) {
    const id = samples[i].trackId;
    let j = i;
    while (j + 1 < samples.length && samples[j + 1].trackId === id) j++;
    if (id !== null) {
      const seg = samples.slice(i, j + 1);
      const prior = samples.slice(Math.max(0, i - lookback), i);
      // Skip the first few seconds of the track itself for "during" when the segment is long enough.
      const settled = seg.length > 6 ? seg.slice(3) : seg;
      segs.push({
        trackId: id,
        start: samples[i].t,
        end: samples[j].t,
        during: mean(settled.map((s) => s.pace)),
        before: prior.length ? mean(prior.map((s) => s.pace)) : mean(seg.slice(0, 2).map((s) => s.pace)),
      });
    }
    i = j + 1;
  }
  return segs;
}

/** One entry per track (merged over repeats), biggest lift first. */
export function trackLifts(samples: RunSample[], tracks: Track[]): TrackLift[] {
  const byId = new Map(tracks.map((t) => [t.id, t]));
  const acc = new Map<number, { before: number[]; during: number[]; seconds: number }>();
  for (const s of trackSegments(samples)) {
    const a = acc.get(s.trackId) ?? { before: [], during: [], seconds: 0 };
    a.before.push(s.before);
    a.during.push(s.during);
    a.seconds += Math.max(1, s.end - s.start + 1);
    acc.set(s.trackId, a);
  }
  const out: TrackLift[] = [];
  for (const [id, a] of acc) {
    const track = byId.get(id);
    if (!track) continue;
    const before = Math.round(mean(a.before));
    const during = Math.round(mean(a.during));
    out.push({ track, before, during, lift: during - before, liftPct: before ? (during - before) / before : 0, seconds: a.seconds });
  }
  return out.sort((x, y) => y.lift - x.lift || y.seconds - x.seconds);
}

export interface ArtistStat {
  artist: string;
  seconds: number;
  tracks: number;
  /** Best lift among this artist's tracks (steps/min) and its %. */
  bestLift: number;
  bestLiftPct: number;
  bestTrack: Track;
}

/** Artist heard the longest this session. */
export function topArtist(lifts: TrackLift[]): ArtistStat | null {
  const by = new Map<string, TrackLift[]>();
  for (const l of lifts) by.set(l.track.artist, [...(by.get(l.track.artist) ?? []), l]);
  let best: ArtistStat | null = null;
  for (const [artist, ls] of by) {
    const seconds = ls.reduce((a, l) => a + l.seconds, 0);
    const top = [...ls].sort((a, b) => b.lift - a.lift)[0];
    const s: ArtistStat = { artist, seconds, tracks: ls.length, bestLift: top.lift, bestLiftPct: top.liftPct, bestTrack: top.track };
    if (!best || s.seconds > best.seconds) best = s;
  }
  return best;
}

/** Share of samples (outside récup/sprint) within ±tol of the target cadence, 0..1; null without target. */
export function targetHitPct(samples: RunSample[], target: number | null | undefined, tol = 0.04): number | null {
  if (!target) return null;
  const run = samples.filter((s) => s.mode === 'run');
  if (!run.length) return null;
  return run.filter((s) => Math.abs(s.pace - target) / target <= tol).length / run.length;
}

/** min/km from distance and time, null if not meaningful. */
export function avgPaceMinPerKm(km: number | undefined, durationSec: number): number | null {
  if (!km || km < 0.01 || durationSec <= 0) return null;
  return durationSec / 60 / km;
}

export function avgCadence(samples: RunSample[]): number | null {
  const run = samples.filter((s) => s.mode !== 'sprint');
  return run.length ? Math.round(mean(run.map((s) => s.pace))) : null;
}

const pct = (x: number) => `${x >= 0 ? '+' : '−'}${Math.abs(Math.round(x * 100))} %`;
export const fmtPct = pct;

/** "Lose Yourself t'a fait passer de 164 à 172 pas/min" (or the steady variant). */
export function liftSentence(l: TrackLift): string {
  if (l.lift >= 2) return `${l.track.title} t'a fait passer de ${l.before} à ${l.during} pas/min`;
  if (l.lift <= -2) return `${l.track.title} t'a fait souffler : ${l.before} → ${l.during} pas/min`;
  return `${l.track.title} t'a gardé calé à ${l.during} pas/min`;
}

/** What the artist would see on their dashboard. */
export function artistSentence(a: ArtistStat): string {
  if (a.bestLift >= 2) return `Ton titre « ${a.bestTrack.title} » a fait accélérer 1 coureur de ${pct(a.bestLiftPct)}`;
  return `« ${a.bestTrack.title} » a tenu 1 coureur au rythme pendant ${Math.round(a.seconds / 60) || 1} min`;
}

/** SVG polyline points for a sparkline in a w×h box; also returns the y of `ref` (target line). */
export function sparkPath(
  pts: { t: number; pace: number }[],
  w: number,
  h: number,
  ref?: number | null,
): { points: string; refY: number | null; min: number; max: number } {
  if (!pts.length) return { points: '', refY: null, min: 0, max: 0 };
  const vals = pts.map((p) => p.pace).concat(ref ? [ref] : []);
  let min = Math.min(...vals) - 4;
  let max = Math.max(...vals) + 4;
  if (max - min < 10) {
    const c = (max + min) / 2;
    min = c - 5;
    max = c + 5;
  }
  const t0 = pts[0].t;
  const span = Math.max(1, pts[pts.length - 1].t - t0);
  const y = (v: number) => h - ((v - min) / (max - min)) * h;
  const points = pts
    .map((p) => `${(pts.length === 1 ? w / 2 : ((p.t - t0) / span) * w).toFixed(1)},${y(p.pace).toFixed(1)}`)
    .join(' ');
  return { points, refY: ref ? y(ref) : null, min: Math.round(min), max: Math.round(max) };
}
