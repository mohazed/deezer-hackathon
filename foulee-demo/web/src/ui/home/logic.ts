// Pure helpers for the home / entry / summary screens (lane 1). Tested in logic.test.ts.
import type { MusicPrefs, RunGoal } from '../../session/types';

export interface Option {
  id: string;
  label: string;
}

/** MUSIC_OPTIONS entries may be plain strings or {id, label}; normalise to {id, label}. */
export function normOptions(raw: unknown): Option[] {
  if (!Array.isArray(raw)) return [];
  return raw
    .map((x): Option | null => {
      if (typeof x === 'string') return { id: x, label: x };
      if (x && typeof x === 'object') {
        const o = x as { id?: unknown; value?: unknown; label?: unknown };
        const id = String(o.id ?? o.value ?? o.label ?? '');
        if (!id) return null;
        return { id, label: String(o.label ?? id) };
      }
      return null;
    })
    .filter((o): o is Option => o !== null);
}

export function toggle(list: string[], id: string): string[] {
  return list.includes(id) ? list.filter((x) => x !== id) : [...list, id];
}

/** Minutes per km for a run goal, or null if the goal is not usable. */
export function targetPaceMinPerKm(goal: RunGoal | null | undefined): number | null {
  if (!goal || !(goal.distanceKm > 0) || !(goal.targetMin > 0)) return null;
  return goal.targetMin / goal.distanceKm;
}

/** 5.25 -> "5:15" */
export function fmtMinPerKm(minPerKm: number): string {
  let m = Math.floor(minPerKm);
  let s = Math.round((minPerKm - m) * 60);
  if (s === 60) {
    m += 1;
    s = 0;
  }
  return `${m}:${String(s).padStart(2, '0')}`;
}

/** Human playlist name from the music prefs, e.g. "Foulée · R&B · 2000s". */
export function playlistName(prefs: MusicPrefs, labels: Record<string, string> = {}): string {
  const parts = [...prefs.genres, ...prefs.eras, ...prefs.moods].map((id) => labels[id] ?? id);
  if (parts.length === 0) return prefs.prompt?.trim() ? `Cadence · ${prefs.prompt.trim()}` : 'Cadence · Mix du moment';
  return `Cadence · ${parts.slice(0, 4).join(' · ')}`;
}

/** Resolve a voice.json line file to a URL the browser can load. */
export function resolveVoiceFile(voiceUrl: string, file: string): string {
  if (/^([a-z][a-z0-9+.-]*:|\/)/i.test(file)) return file;
  if (file.startsWith('audio/')) return `/${file}`;
  const dir = voiceUrl.slice(0, voiceUrl.lastIndexOf('/') + 1);
  return dir + file;
}

/** Append an id once (keeps first-played order). */
export function addOnce<T>(list: T[], v: T | null | undefined): T[] {
  if (v === null || v === undefined || list.includes(v)) return list;
  return [...list, v];
}

export const CALIBRATION_SEC = 180;

// ---------- coaches (entry carousel + settings) ----------

/** Pseudo coach id for the user's own coach ("Créer mon coach"). */
export const CUSTOM_COACH = '__custom__';
export const NO_COACH = '__none__';

const COACH_EMOJIS: Readonly<Record<string, string>> = {
  'hype-us': '🔥',
  'grande-soeur': '🫶',
  sergent: '🪖',
  'pote-quartier': '🤝',
  commentateur: '🎙️',
  zen: '🧘',
  'rappeur-egotrip': '🎤',
  mamie: '👵',
  'prof-philo': '📚',
  'speaker-salle': '🥊',
  eric: '🎙️',
  tibo: '💪',
  [CUSTOM_COACH]: '✨',
  [NO_COACH]: '🚫',
};

export function coachEmoji(id: string): string | undefined {
  return Object.hasOwn(COACH_EMOJIS, id) ? COACH_EMOJIS[id] : undefined;
}

const COACH_COLORS: Record<string, string> = {
  'hype-us': '#FF5C38',
  'grande-soeur': '#B5446E',
  sergent: '#3E6B4F',
  'pote-quartier': '#8F6B3E',
  commentateur: '#3E6B8F',
  zen: '#2F7D5B',
  'rappeur-egotrip': '#7E3FBF',
  mamie: '#2B4C7E',
  'prof-philo': '#5A4B8F',
  'speaker-salle': '#C2452D',
  eric: '#1A1A2E',
  tibo: '#E85D04',
  [CUSTOM_COACH]: '#A238FF',
  [NO_COACH]: '#373342',
};
const FALLBACK_COLORS = ['#2B4C7E', '#B5446E', '#C2452D', '#2F7D5B', '#5A4B8F', '#8F6B3E'];

export function coachColor(id: string): string {
  if (COACH_COLORS[id]) return COACH_COLORS[id];
  let h = 0;
  for (const ch of id) h = (h * 31 + ch.charCodeAt(0)) >>> 0;
  return FALLBACK_COLORS[h % FALLBACK_COLORS.length];
}

export function coachGradient(color: string) {
  return {
    backgroundColor: color,
    backgroundImage: [
      'radial-gradient(ellipse at 12% 4%, rgb(255 220 244 / 30%), transparent 64%)',
      'linear-gradient(145deg, rgb(208 187 255 / 32%) 0%, transparent 42%, rgb(15 8 43 / 64%) 100%)',
    ].join(', '),
  };
}

const COACH_INITIALS: Record<string, string> = {
  'hype-us': 'HC',
  'grande-soeur': 'GS',
  sergent: 'SG',
  'pote-quartier': 'PQ',
  commentateur: 'CO',
  zen: 'ZN',
  'rappeur-egotrip': 'RE',
  mamie: 'MA',
  'prof-philo': 'PP',
  'speaker-salle': 'SP',
  eric: 'ER',
  tibo: 'TB',
  [CUSTOM_COACH]: 'MC',
};

/** Two-letter avatar for a coach: "La grande sœur" -> "GS". */
export function coachInitials(id: string, name: string): string {
  if (COACH_INITIALS[id]) return COACH_INITIALS[id];
  const w = name
    .replace(/^(le|la|les|l')\s*/i, '')
    .split(/[\s-]+/)
    .filter((x) => x && !/^(de|du|des|le|la)$/i.test(x));
  if (w.length === 0) return '?';
  if (w.length === 1) return w[0].slice(0, 2).toUpperCase();
  return (w[0][0] + w[1][0]).toUpperCase();
}

/** Saved coach choice: selected id + personality prompts the user edited (or wrote, under CUSTOM_COACH). */
export interface CoachPrefs {
  coachId: string;
  prompts: Record<string, string>;
}

const COACH_KEY = 'foulee.coach.v1';

export function parseCoachPrefs(raw: string | null | undefined, fallbackId: string): CoachPrefs {
  const base: CoachPrefs = { coachId: fallbackId, prompts: {} };
  if (!raw) return base;
  try {
    const j = JSON.parse(raw) as Partial<CoachPrefs>;
    const prompts: Record<string, string> = {};
    if (j.prompts && typeof j.prompts === 'object') {
      for (const [k, v] of Object.entries(j.prompts)) if (typeof v === 'string' && v.trim()) prompts[k] = v;
    }
    const coachId = typeof j.coachId === 'string' && j.coachId ? j.coachId : fallbackId;
    return { coachId: coachId === CUSTOM_COACH && !prompts[CUSTOM_COACH] ? fallbackId : coachId, prompts };
  } catch {
    return base;
  }
}

export function loadCoachPrefs(fallbackId: string): CoachPrefs {
  try {
    return parseCoachPrefs(localStorage.getItem(COACH_KEY), fallbackId);
  } catch {
    return { coachId: fallbackId, prompts: {} };
  }
}

export function saveCoachPrefs(p: CoachPrefs): void {
  try {
    localStorage.setItem(COACH_KEY, JSON.stringify(p));
  } catch {
    // private mode: keep in memory only
  }
}

/** Index of the card nearest the left edge of a scroll-snap carousel. */
export function snapIndex(scrollLeft: number, step: number, count: number): number {
  if (!(step > 0) || count <= 0) return 0;
  return Math.max(0, Math.min(count - 1, Math.round(scrollLeft / step)));
}

/** "R&B, Rap US, Années 2000" (or a fallback) for the compact Musique row. */
export function musicSummary(prefs: MusicPrefs, labels: Record<string, string> = {}): string {
  const parts = [...prefs.genres, ...prefs.eras, ...prefs.moods].map((id) => labels[id] ?? id);
  if (parts.length) return parts.slice(0, 4).join(', ');
  return prefs.prompt?.trim() || 'Mix du moment';
}
