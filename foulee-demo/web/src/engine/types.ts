// Shared types — mirrors CONTRACT.md "Engine API". Do not change without telling the coordinator.

export type Mode = 'run' | 'recup' | 'sprint';

export interface Track {
  id: number;
  title: string;
  artist: string;
  cover: string;
  file: string;
  duration: number;
  bpm: number;
  beats: number[];
  downbeats: number[];
  hookStart: number;
  energy: number;
  calm: boolean;
  /** 2 = half-time (pace = bpm × 2), 1 = full-time (pace = bpm). Default 2 if missing. */
  stepsPerBeat?: 1 | 2;
  // --- Revision 3 (style tags, optional)
  genre?: string; // 'rap-us' | 'rnb' | 'pop' | 'electro' | 'rock'
  era?: string; // '90s' | '2000s' | '2010s' | '2020s'
  moods?: string[]; // subset of 'motivation' | 'energie' | 'detente' | 'focus' | 'fun'
}

export type TransitionKind = 'none' | 'crossfade' | 'walkman' | 'hook';

export interface VoiceLine {
  id: string;
  role: 'coach' | 'countdown' | 'artist' | 'friend';
  text: string;
  file: string;
  duration: number;
}

export interface EngineEvent {
  t: number;
  type:
    | 'start'
    | 'track_change'
    | 'pace_change'
    | 'sprint'
    | 'recup_on'
    | 'recup_off'
    | 'voice'
    | 'artist_cheer'
    | 'stop';
  label: string;
}

export interface EngineState {
  playing: boolean;
  pace: number;
  mode: Mode;
  current: Track | null;
  next: Track | null;
  trackBpm: number | null; // current track bpm
  matchRatio: number | null; // pace / (bpm*2), 1.0 = perfect
  positionSec: number; // position in current track
  voice: VoiceLine | null; // line currently speaking
  ducking: boolean;
  events: EngineEvent[]; // newest last, keep last 50
  // --- Revision 2
  rhythmWarning: boolean; // true while the runner has been warned (grace period)
  stepsPerBeat: 1 | 2; // current track (2 if no track)
  transition: TransitionKind; // transition in progress
  // --- Revision 3
  targetCadence: number | null; // run-goal cadence (spm) the engine selects for, null = follow the pace
}

export interface Engine {
  start(): Promise<void>; // call from a user gesture
  stop(): void;
  setPace(spm: number): void;
  setRecup(on: boolean): void;
  sprint(): void;
  artistCheer(): void;
  friendCheer(): void;
  getState(): EngineState;
  subscribe(fn: (s: EngineState) => void): () => void;
  onBeat(fn: (b: { index: number; isDownbeat: boolean }) => void): () => void; // fires on the audible beat
  onStep(fn: () => void): () => void; // simulated footstep at `pace`, phase-locked to beats when matched
  // --- Revision 3
  /** Run goal: select tracks at this cadence instead of the live pace (null = follow the pace). */
  setTargetCadence(spm: number | null): void;
  /** Stop and release audio + timers (engines made with loadEngine(opts)). */
  dispose?(): void;
}
