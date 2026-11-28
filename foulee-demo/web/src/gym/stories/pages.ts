// Pure helpers for the gym "stories" view: which page the session shows, exercise names, coach look.
import type { GymProgram } from '../../session/types';
import { type GymState, REST_BEEP_FROM_SEC, remainingSec } from '../machine';

/** 1 Exercice · 2 Série · 3 Repos · 4 Dix dernières secondes · 5 Le coach parle. */
export type StoryPage = 1 | 2 | 3 | 4 | 5;
export const STORY_PAGES = 5;

export const DEFAULT_MUSCU_EXERCISES = ['Développé couché', 'Squat', 'Soulevé de terre', 'Tractions', 'Rowing', 'Fentes'];
export const DEFAULT_HYROX_STATIONS = [
  'SkiErg',
  'Sled push',
  'Sled pull',
  'Burpee broad jumps',
  'Rowing',
  'Farmers carry',
  'Sandbag lunges',
  'Wall balls',
];

/** One name per exercise of the program: its own names if it has some, else the default list, then "Exercice N". */
export function exerciseNames(program: GymProgram): string[] {
  const own = (program as GymProgram & { exerciseNames?: string[] }).exerciseNames;
  const hyrox = program.style === 'hyrox';
  const base = own?.length ? own : hyrox ? DEFAULT_HYROX_STATIONS : DEFAULT_MUSCU_EXERCISES;
  const n = Math.max(1, program.exercises);
  return Array.from({ length: n }, (_, i) => base[i] ?? `${hyrox ? 'Station' : 'Exercice'} ${i + 1}`);
}

/** Page for a (non paused) phase. */
function phasePage(phase: GymState['phase'], rem: number | null): StoryPage {
  switch (phase) {
    case 'set':
      return 2;
    case 'rest':
      return rem != null && rem <= REST_BEEP_FROM_SEC ? 4 : 3;
    case 'overtime':
      return 3;
    default:
      return 1; // waiting, countdown, done
  }
}

/** The page the session shows by itself: the coach while he speaks, else the page of the machine state. */
export function autoPage(s: GymState, now: number, speaking: boolean): StoryPage {
  if (speaking) return 5;
  return statePage(s, now);
}

/** Page of the machine state alone (paused: the page it was paused from). */
export function statePage(s: GymState, now: number): StoryPage {
  if (s.phase === 'paused') {
    const from = s.pausedFrom ?? 'waiting';
    return from === 'rest' || from === 'overtime' ? 3 : phasePage(from, null);
  }
  return phasePage(s.phase, remainingSec(s, now));
}

/** Manual browsing: left third goes back, the rest goes forward. */
export function tapTarget(page: StoryPage, x: number, width: number): StoryPage {
  const back = width > 0 && x < width / 3;
  const next = back ? page - 1 : page + 1;
  return Math.max(1, Math.min(STORY_PAGES, next)) as StoryPage;
}

const COACH_COLORS: Record<string, string> = {
  'hype-us': '#C2410C',
  'grande-soeur': '#B5446E',
  sergent: '#4D5B2E',
  commentateur: '#1F6F8B',
  'speaker-salle': '#A16207',
  'rappeur-egotrip': '#9F1239',
  'pote-quartier': '#2E7D5B',
  zen: '#3E6B8F',
  mamie: '#9C5B3B',
  'prof-philo': '#475569',
};
const FALLBACK_COLORS = ['#B5446E', '#1F6F8B', '#2E7D5B', '#C2410C', '#3E6B8F'];

export function coachColor(coachId: string): string {
  if (COACH_COLORS[coachId]) return COACH_COLORS[coachId];
  let h = 0;
  for (const c of coachId) h = (h * 31 + c.charCodeAt(0)) >>> 0;
  return FALLBACK_COLORS[h % FALLBACK_COLORS.length];
}

/** "La grande sœur" -> "GS", "Hype coach US" -> "HC". */
export function coachInitials(name: string): string {
  const words = name
    .replace(/[«»"']/g, ' ')
    .split(/\s+/)
    .filter((w) => w && !/^(la|le|les|l|the|un|une|mon|ma)$/i.test(w));
  const letters = words.slice(0, 2).map((w) => w[0]!.toUpperCase());
  return letters.join('') || 'C';
}
