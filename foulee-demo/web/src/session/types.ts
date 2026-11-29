// Shared session contract (CONTRACT.md, Revision 3). Owned by the coordinator: do not change without telling them.

export type MusicPrefs = {
  /** Free text from the chatbot, e.g. "R&B hip-hop années 2000". */
  prompt?: string;
  genres: string[]; // e.g. 'rap-us', 'rap-fr', 'rnb', 'pop', 'electro', 'rock'
  eras: string[]; // e.g. '90s', '2000s', '2010s', '2020s'
  moods: string[]; // 'motivation' | 'energie' | 'detente' | 'focus' | 'fun'
};

export interface Coach {
  id: string; // kebab-case, e.g. 'eric', 'grande-soeur' (Marine)
  name: string; // display name, e.g. 'Éric', 'Marine'
  tagline: string; // one line under the name
  lang: 'en' | 'fr';
  prompt: string; // personality prompt, editable in the entry screen
  gradiumVoiceId?: string;
  /** URL of this coach's voice.json (same schema as public/voice.json). */
  voiceUrl: string;
}

export interface RunGoal {
  distanceKm: number; // e.g. 10
  targetMin: number; // e.g. 50  -> 5:00 /km
}

export interface RunIntervalGroup {
  id: number;
  repeats: number;
  effortUnit?: 'time' | 'distance';
  effortSec: number;
  effortKm?: number;
  effortSpeedKmh?: number;
  recoverySec: number;
}

export interface RunProgram {
  warmupSec: number;
  warmupSpeedKmh?: number;
  groups: RunIntervalGroup[];
  cooldownSec: number;
  cooldownSpeedKmh?: number;
}

/** One programmed exercise of a gym session (lane 3). */
export interface ExercisePlan {
  id: string;
  name: string; // e.g. 'Développé couché', 'SkiErg', 'Run'
  sets: number;
  /** Reps per set: a number, a range ('8-10') or 'AMRAP'. */
  reps?: number | string;
  loadKg?: number;
  /** Timed set: auto-ends after this many seconds (planks, Hyrox stations, intervals). */
  durationSec?: number;
  /** Distance label for Hyrox stations / runs, e.g. '1000 m', '1 km'. */
  distanceLabel?: string;
  restAfterSetSec: number;
  restAfterExerciseSec: number;
  notes?: string;
  /** 'run' = Hyrox 1 km run between stations; 'station' = Hyrox station; default 'lift'. */
  kind?: 'lift' | 'station' | 'run';
  /** "Chanson surprise" gag on the first set of this exercise. */
  surprise?: boolean;
  /** Set / rep / rest settings changed for this exercise only (the common settings no longer overwrite them). */
  custom?: boolean;
}

/** Settings shared by every lift of the programme (set once, applied to all non-custom exercises). */
export interface GymDefaults {
  sets: number;
  reps: number | string;
  restSetSec: number;
  restExerciseSec: number;
}

export interface GymProgram {
  style: 'muscu' | 'hyrox';
  exercises: number;
  setsPerExercise: number;
  restBetweenSetsSec: number; // e.g. 90
  restBetweenExercisesSec: number; // e.g. 180..420
  /** When present and non-empty, overrides exercises / setsPerExercise / rest fields (those stay as a summary). */
  plan?: ExercisePlan[];
  /** Program name, e.g. 'Push', 'Hyrox standard', 'Ma séance'. */
  name?: string;
  /** Template id it came from (lane 3 templates), if any. */
  templateId?: string;
  /** Common settings for all exercises (entry screen). */
  defaults?: GymDefaults;
}

export interface SessionConfig {
  music: MusicPrefs;
  coachId: string;
  /** Set when the user edited the coach prompt or wrote their own. */
  coachPrompt?: string;
  mode: 'run' | 'gym';
  run?: RunGoal | null; // null = free run (today's behaviour)
  runProgram?: RunProgram;
  gym?: GymProgram;
  /** Track ids chosen by buildPlaylist() for this session. */
  playlist: number[];
}
