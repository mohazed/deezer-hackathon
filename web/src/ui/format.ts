import type { EngineEvent, EngineState, Track, VoiceLine } from '../engine';
import { stride } from './hooks';

export const fmtTime = (sec: number) => {
  const s = Math.max(0, Math.floor(sec));
  return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`;
};

export const fmtKm = (km: number) => km.toFixed(2).replace('.', ',');

/** Running pace in min/km from cadence. */
export const fmtAllure = (pace: number) => fmtTime(1000 / ((pace * stride(pace)) / 60));

/** Event type → short French tag. Unknown (newer) engine types fall back to no tag. */
export const EVENT_LABEL: Partial<Record<EngineEvent['type'] | (string & {}), string>> = {
  start: 'Départ',
  track_change: 'Morceau',
  pace_change: 'Allure',
  sprint: 'Sprint',
  recup_on: 'Récup',
  recup_off: 'Reprise',
  voice: 'Voix',
  artist_cheer: 'Artiste',
  stop: 'Arrêt',
  rhythm_warning: 'Rythme',
  walkman: 'Cassette',
};

export const VOICE_WHO: Record<VoiceLine['role'], string> = {
  coach: 'Coach',
  countdown: 'Coach',
  artist: "Message d'artiste",
  friend: 'Message ami',
};

const COUNTDOWN: Record<string, string> = { countdown_3: '3', countdown_2: '2', countdown_1: '1', countdown_go: 'GO' };

/** Big countdown glyph while a countdown line is speaking. */
export function countdownGlyph(v: VoiceLine | null): string | null {
  if (!v || v.role !== 'countdown') return null;
  if (COUNTDOWN[v.id]) return COUNTDOWN[v.id];
  const t = v.text.toLowerCase();
  if (/three|trois/.test(t)) return '3';
  if (/two|deux/.test(t)) return '2';
  if (/\bone\b|\bun\b/.test(t)) return '1';
  return 'GO';
}

/** Revision 2 state fields, read defensively until every engine build exposes them. */
export type Transition = 'none' | 'crossfade' | 'walkman' | 'hook';
export interface Rev2 {
  rhythmWarning: boolean;
  stepsPerBeat: 1 | 2;
  transition: Transition;
}
export function rev2(s: EngineState): Rev2 {
  const x = s as EngineState & Partial<Rev2>;
  const trackSpb = (s.current as (Track & { stepsPerBeat?: 1 | 2 }) | null)?.stepsPerBeat;
  return {
    rhythmWarning: x.rhythmWarning === true,
    stepsPerBeat: x.stepsPerBeat === 1 || x.stepsPerBeat === 2 ? x.stepsPerBeat : trackSpb === 1 ? 1 : 2,
    transition: x.transition ?? 'none',
  };
}
