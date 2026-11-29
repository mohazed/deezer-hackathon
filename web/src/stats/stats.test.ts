import { describe, expect, it } from 'vitest';
import type { Track } from '../engine/types';
import {
  artistSentence,
  avgPaceMinPerKm,
  downsample,
  gymHeadline,
  liftSentence,
  likedArtists,
  normalizeGymStats,
  parsePlaylistRef,
  pushSample,
  repsValue,
  deList,
  sparkPath,
  targetHitPct,
  tasteOf,
  topArtist,
  trackLifts,
  trackSegments,
  voteTaste,
  type RunSample,
} from './index';

const tr = (id: number, title: string, artist: string): Track => ({
  id, title, artist, cover: '', file: '', duration: 30, bpm: 86, beats: [], downbeats: [], hookStart: 0, energy: 0.5, calm: false,
});
const A = tr(1, 'Lose Yourself', 'Eminem');
const B = tr(2, 'NOKIA', 'Drake');
const C = tr(3, 'Without Me', 'Eminem');

function run(spec: [number, number | null, number][]): RunSample[] {
  // [seconds, trackId, pace]
  const out: RunSample[] = [];
  let t = 0;
  for (const [n, id, pace] of spec) for (let i = 0; i < n; i++) out.push({ t: t++, pace, trackId: id, mode: 'run' });
  return out;
}

describe('run stats', () => {
  const samples = run([
    [20, 2, 164],
    [20, 1, 172],
    [20, 3, 170],
  ]);
  it('splits into track segments with before/during cadence', () => {
    const s = trackSegments(samples);
    expect(s.map((x) => x.trackId)).toEqual([2, 1, 3]);
    expect(s[1].before).toBe(164);
    expect(s[1].during).toBe(172);
  });
  it('ranks per-track lifts and writes the sentence', () => {
    const l = trackLifts(samples, [A, B, C]);
    expect(l[0].track.id).toBe(1);
    expect(l[0].lift).toBe(8);
    expect(liftSentence(l[0])).toBe("Lose Yourself t'a fait passer de 164 à 172 pas/min");
  });
  it('picks the top artist by listening time', () => {
    const a = topArtist(trackLifts(samples, [A, B, C]))!;
    expect(a.artist).toBe('Eminem');
    expect(a.bestTrack.id).toBe(1);
    expect(artistSentence(a)).toContain('+5 %');
  });
  it('computes target hit share outside sprint/recup', () => {
    const s = [...samples, { t: 99, pace: 200, trackId: 1, mode: 'sprint' as const }];
    expect(targetHitPct(s, 170)).toBeCloseTo(1, 5);
    expect(targetHitPct(s, 150)).toBe(0);
    expect(targetHitPct(s, null)).toBeNull();
  });
  it('downsamples and builds a sparkline', () => {
    const d = downsample(samples, 10);
    expect(d).toHaveLength(10);
    const p = sparkPath(d, 100, 40, 170);
    expect(p.points.split(' ')).toHaveLength(10);
    expect(p.refY).not.toBeNull();
    expect(sparkPath([], 100, 40).points).toBe('');
  });
  it('pace from km and time', () => {
    expect(avgPaceMinPerKm(2, 600)).toBe(5);
    expect(avgPaceMinPerKm(0, 600)).toBeNull();
  });
  it('pushSample ignores paused engine', () => {
    const l: RunSample[] = [];
    pushSample(l, { playing: false, pace: 160, current: null, mode: 'run' }, 1);
    pushSample(l, { playing: true, pace: 161.4, current: A, mode: 'run' }, 2);
    expect(l).toEqual([{ t: 2, pace: 161, trackId: 1, mode: 'run' }]);
  });
});

describe('gym stats', () => {
  const plan = [
    { name: 'SkiErg', sets: 3, distanceLabel: '1000 m' },
    { name: 'Sled push', sets: 3 },
  ];
  it('lane C payload: overlays perExercise on the plan and flags an early exit', () => {
    const g = normalizeGymStats(
      { durationSec: 300, setsDone: 4, exercisesDone: 1, tracksPlayed: [1, 99], perExercise: [{ name: 'SkiErg', sets: 3 }, { name: 'Sled push', sets: 1 }], completed: false },
      plan,
      'hyrox',
      [A],
    );
    expect(g.exercises.map((e) => e.setsDone)).toEqual([3, 1]);
    expect(g.exercises[0].reps).toBe('1000 m');
    expect(g.exercisesDone).toBe(1);
    expect(g.tracksPlayed.map((t) => t.id)).toEqual([1]);
    expect(gymHeadline(g).kicker).toBe('Séance Hyrox interrompue');
  });
  it('computes volume from reps ranges and loads', () => {
    const g = normalizeGymStats(
      { setsDone: 6, perExercise: [{ name: 'Squat', sets: 4, reps: '8-12', loadKg: 60 }, { name: 'Dips', sets: 2, reps: 'AMRAP' }] },
      [{ name: 'Squat', sets: 4 }, { name: 'Dips', sets: 2 }],
      'muscu',
      [],
    );
    expect(repsValue('8-12')).toBe(10);
    expect(g.volumeKg).toBe(2400);
    expect(g.completed).toBe(true);
    expect(gymHeadline(g).kicker).toBe('Séance muscu terminée');
  });
  it('no payload: unknown completion, neutral headline', () => {
    const g = normalizeGymStats(undefined, plan, 'muscu', []);
    expect(g.completed).toBeNull();
    expect(gymHeadline(g).kicker).toBe('Séance muscu');
  });
});

describe('deezer + taste', () => {
  it('parses playlist links and ids', () => {
    expect(parsePlaylistRef('https://www.deezer.com/fr/playlist/1313621735?utm=x')).toBe('1313621735');
    expect(parsePlaylistRef('deezer.com/playlist/908622995')).toBe('908622995');
    expect(parsePlaylistRef(' 1111 ')).toBe('1111');
    expect(parsePlaylistRef('https://deezer.page.link/abc')).toBe('https://deezer.page.link/abc');
    expect(parsePlaylistRef('hello')).toBeNull();
  });
  it('votes toggle and exclude each other', () => {
    let t = voteTaste({ likes: {}, skips: {} }, A, 'like');
    expect(tasteOf(t, 1)).toBe('like');
    t = voteTaste(t, A, 'skip');
    expect(tasteOf(t, 1)).toBe('skip');
    t = voteTaste(t, A, 'skip');
    expect(tasteOf(t, 1)).toBeNull();
    t = voteTaste(voteTaste(voteTaste(t, A, 'like'), C, 'like'), B, 'like');
    expect(likedArtists(t, 1)).toEqual(['Eminem']);
    expect(deList(['Eminem', 'Drake'])).toBe('d’Eminem et de Drake');
  });
});
