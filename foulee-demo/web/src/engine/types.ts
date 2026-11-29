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
  genre?: string; // 'rap-us' | 'rap-fr' | 'rnb' | 'pop' | 'electro' | 'rock'
  era?: string; // '90s' | '2000s' | '2010s' | '2020s'
  moods?: string[]; // subset of 'motivation' | 'energie' | 'detente' | 'focus' | 'fun'
  /** 2 = hand-picked by the user, 1 = classic, 0/undefined = normal (src/playlist/priority.ts). */
  priority?: 0 | 1 | 2;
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
  /**
   * On `track_change` and `pace_change`: true when the MUSIC's tempo changed (new track > 4 % away in
   * cadence, walkman, pace-follow), false for a same-pace DJ blend, the opener, a target change or a rhythm
   * warning. Coach logic should speak about pace only when this is true. Absent on other event types.
   */
  paceChanged?: boolean;
  /** On `track_change`: why the track changed ('steady' | 'pace' | 'sprint' | 'walkman' | 'start' …). */
  reason?: string;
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
  targetCadence: number | null; // run-goal cadence (spm) for the coach only; the music always follows the pace
  // --- Lane A (v3 fixes), optional so older mocks keep compiling
  /** Sprint countdown glyph, set exactly when each count is HEARD (output latency compensated). */
  countdown?: '3' | '2' | '1' | 'GO' | null;
  /** true between pause() and start(): same track, same position, audio clock frozen. */
  paused?: boolean;
}

export interface Engine {
  start(): Promise<void>; // call from a user gesture
  stop(): void;
  setPace(spm: number): void;
  setRecup(on: boolean): void;
  skipTrack(): void;
  /** Deezer "previous": restart the current track past ~3 s, else play the one before (optional for mocks). */
  previousTrack?(): void;
  signalRunPhase(effort: boolean): void;
  sprint(): void;
  /** Stop a running sprint (the sprint is a toggle: it lasts until this is called). */
  stopSprint?(): void;
  artistCheer(): void;
  friendCheer(): void;
  getState(): EngineState;
  subscribe(fn: (s: EngineState) => void): () => void;
  onBeat(fn: (b: { index: number; isDownbeat: boolean }) => void): () => void; // fires on the audible beat
  onStep(fn: () => void): () => void; // simulated footstep at `pace`, phase-locked to beats when matched
  // --- Revision 3
  /** Run goal for the coach (null = none). Never changes the music: tracks follow setPace only. */
  setTargetCadence(spm: number | null): void;
  /** Stop and release audio + timers (engines made with loadEngine(opts)). */
  dispose?(): void;
  // --- Lane A (v3 fixes)
  /** Freeze the music where it is (AudioContext suspended). start() resumes the same track at the same spot. */
  pause?(): void;
  /** Replace the pool pick() draws from (decodes new files first). The playing track keeps playing. */
  setTracks?(tracks: Track[]): Promise<void>;
  /** Add tracks to the pool (already-loaded ids are skipped). */
  addTracks?(tracks: Track[]): Promise<void>;
  // --- Session script (coach + DJ, src/script)
  /** Personalised lines (decoded) that override the coach's generic ones; see src/script/content.ts for keys. */
  addLines?(lines: { key: string; text: string; role: 'coach' | 'artist'; buffer: AudioBuffer }[]): void;
  /** Play a script line on the next downbeat (e.g. `km_3`). False when it is not rendered. */
  cue?(key: string): boolean;
  // --- Revision 4: track length follows the session
  /** Where the session is (0..1) and whether this is an effort (true), a recovery (false) or neither (null). */
  setSessionContext?(c: { progress?: number | null; effort?: boolean | null }): void;
  // --- Full tracks (Deezer SDK)
  /** Mute the preview music (voices stay): the full track plays through the Deezer SDK instead. */
  setMusicMuted?(on: boolean): void;
}
