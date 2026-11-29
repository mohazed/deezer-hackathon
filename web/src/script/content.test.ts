import { describe, expect, it } from 'vitest';
import type { Track } from '../engine/types';
import type { ExercisePlan } from '../session/types';
import { cleanTitle, cueFor, gymScript, PERSONAS, runScript } from './content';

const track = (id: number, title: string, artist: string, bpm: number, spb: 1 | 2 = 2): Track =>
  ({ id, title, artist, bpm, stepsPerBeat: spb, energy: 0.8, genre: 'rap-us', era: '2010s', beats: [], downbeats: [], hookStart: 4, duration: 30, file: '', cover: '', calm: false }) as unknown as Track;

const tracks = [track(1, 'HUMBLE.', 'Kendrick Lamar', 75), track(2, 'One More Time (Radio Edit)', 'Daft Punk', 122, 1)];
const plan: ExercisePlan[] = [
  { id: 'a', name: 'Squat', sets: 3, reps: 5, loadKg: 80, restAfterSetSec: 90, restAfterExerciseSec: 180 },
  { id: 'b', name: 'Développé couché', sets: 2, reps: 8, loadKg: 60, restAfterSetSec: 90, restAfterExerciseSec: 0 },
];

describe('session script', () => {
  it('run script: no track or artist talk, pace-change lines and every km, for every coach', () => {
    for (const id of Object.keys(PERSONAS)) {
      const s = runScript(id, tracks, { distanceKm: 5, targetMin: 25 }, 170);
      expect(s.some((l) => l.key.startsWith('dj@') || l.role === 'artist')).toBe(false);
      expect(s.some((l) => /^(steady|back_on_beat)/.test(l.key) || l.key.includes('@'))).toBe(false);
      for (const l of s) expect(l.text).not.toMatch(/HUMBLE|Kendrick|One More Time|Daft Punk/);
      for (const k of ['recup_start~0', 'recup_end~0', 'sprint_end~0', 'rhythm_warning_slow~0', 'rhythm_warning_fast~0', 'slowing_beat~0', 'speeding_beat~0', 'run_target_cadence_170~0'])
        expect(s.some((l) => l.key === k)).toBe(true);
      for (let n = 1; n <= 5; n++) expect(s.some((l) => l.key === `km_${n}`)).toBe(true);
      for (const l of s) expect(l.text).not.toMatch(/undefined|NaN|\$\{/);
    }
  });

  it('announces exercise, set, reps and load, and what comes next during the rest', () => {
    const s = gymScript('grande-soeur', plan, tracks);
    const get = (k: string) => s.find((l) => l.key === k)?.text ?? '';
    expect(get('gym_set_start:0:0')).toMatch(/Squat, série 1 sur 3\. 5 reps à 80 kilos/);
    expect(get('gym_set_start:0:2')).toMatch(/dernière|la der\b|ultime|plus qu'une/i);
    expect(get('gym_rest_start:0:1')).toMatch(/2 sur 3/);
    expect(get('gym_exercise_done:1')).toMatch(/Ensuite : Développé couché, 2 séries de 8 reps à 60 kilos/);
    expect(get('djg@1')).toContain('HUMBLE.');
    expect(get('gym_session_done')).toMatch(/2 exercices, 5 séries/);
    for (const l of s) expect(l.text).not.toMatch(/undefined|NaN|\$\{/);
  });

  it('cleans titles and picks the right technique cue', () => {
    expect(cleanTitle('Lose Yourself (From 8 Mile) [Remastered]')).toBe('Lose Yourself');
    expect(cueFor('Sled pull', 'en')).toMatch(/hand over hand/);
    expect(cueFor('Tractions', 'fr')).toMatch(/Poitrine vers la barre/);
  });
});
