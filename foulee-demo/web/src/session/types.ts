// Shared session contract (CONTRACT.md, Revision 3). Owned by the coordinator: do not change without telling them.

export type MusicPrefs = {
  /** Free text from the chatbot, e.g. "R&B hip-hop années 2000". */
  prompt?: string;
  genres: string[]; // e.g. 'rap-us', 'rnb', 'pop', 'electro', 'rock'
  eras: string[]; // e.g. '90s', '2000s', '2010s', '2020s'
  moods: string[]; // 'motivation' | 'energie' | 'detente' | 'focus' | 'fun'
};

export interface Coach {
  id: string; // kebab-case, e.g. 'hype-us', 'grande-soeur'
  name: string; // display name, e.g. 'La grande sœur'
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

export interface GymProgram {
  style: 'muscu' | 'hyrox';
  exercises: number;
  setsPerExercise: number;
  restBetweenSetsSec: number; // e.g. 90
  restBetweenExercisesSec: number; // e.g. 180..420
}

export interface SessionConfig {
  music: MusicPrefs;
  coachId: string;
  /** Set when the user edited the coach prompt or wrote their own. */
  coachPrompt?: string;
  mode: 'run' | 'gym';
  run?: RunGoal | null; // null = free run (today's behaviour)
  gym?: GymProgram;
  /** Track ids chosen by buildPlaylist() for this session. */
  playlist: number[];
}
