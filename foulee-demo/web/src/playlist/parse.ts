// Local French/English keyword parser for the music chatbot (offline fallback of POST /api/music).
import type { MusicPrefs } from '../session/types';

export const GENRES = ['rap-us', 'rap-fr', 'rnb', 'pop', 'electro', 'rock'] as const;
export const ERAS = ['90s', '2000s', '2010s', '2020s'] as const;
export const MOODS = ['motivation', 'energie', 'detente', 'focus', 'fun'] as const;

/** Labels for the toggle buttons (French UI). */
export const MUSIC_OPTIONS = {
  genres: [
    { id: 'rap-us', label: 'Rap US' },
    { id: 'rap-fr', label: 'Rap FR' },
    { id: 'rnb', label: 'R&B' },
    { id: 'pop', label: 'Pop' },
    { id: 'electro', label: 'Électro' },
    { id: 'rock', label: 'Rock' },
  ],
  eras: [
    { id: '90s', label: 'Années 90' },
    { id: '2000s', label: 'Années 2000' },
    { id: '2010s', label: 'Années 2010' },
    { id: '2020s', label: 'Récent' },
  ],
  moods: [
    { id: 'motivation', label: 'Motivation' },
    { id: 'energie', label: 'Énergie' },
    { id: 'detente', label: 'Détente' },
    { id: 'focus', label: 'Focus' },
    { id: 'fun', label: 'Fun' },
  ],
} as const;

/** Lowercase, no accents, '&' kept, punctuation → spaces (so "hip-hop" → "hip hop"). */
export function normalizeText(s: string): string {
  return ` ${s
    .toLowerCase()
    .normalize('NFD')
    .replace(/[̀-ͯ]/g, '')
    .replace(/[’']/g, ' ')
    .replace(/[^a-z0-9&+ ]+/g, ' ')
    .replace(/\s+/g, ' ')
    .trim()} `;
}

// Each pattern is matched on normalizeText() output (padded with spaces, so \b works on words).
const GENRE_RULES: [string, RegExp][] = [
  ['rnb', /\b(r ?& ?b|rnb|r n b|rhythm and blues|soul|rihanna|beyonce|usher|mariah|alicia keys|sza|weeknd|tlc|destiny)\b/],
  // French rap first: "rap français" must not fall into rap US only
  ['rap-fr', /\b(rap (fr|francais|french)|rap fr|francais|french rap|drill fr|ninho|jul|pnl|sch|booba|nekfeu|damso|aya|tiakola|gazo|niska|orelsan|soolking|sdm|werenoi|vacra|hamza|laylow|bigflo|lomepal)\b/],
  ['rap-us', /\b(rap us|us rap|americain|rap|raps|rappeur|rappeurs|hip ?hop|hiphop|trap|gangsta|west coast|east coast|eminem|drake|kendrick|2pac|tupac|biggie|dre|snoop|50 cent|jay z|kanye|travis scott)\b/],
  ['pop', /\b(pop|tubes?|hits?|variete|top 50|britney|taylor swift|dua lipa|harry styles|ed sheeran|kesha|mainstream|chart)\b/],
  ['electro', /\b(electro|electronique|edm|house|techno|dance|club|daft punk|avicii|guetta|dj)\b/],
  ['rock', /\b(rock|guitares?|queen|metal|punk|indie|killers|white stripes|imagine dragons|coldplay)\b/],
];

const ERA_RULES: [string, RegExp][] = [
  ['90s', /\b(90|90s|1990|1990s|annees? 90|nineties|quatre vingt dix|old ?school|classiques?|vieux|vintage)\b/],
  ['2000s', /\b(2000|2000s|00s|annees? 2000|deux mille|y2k|noughties)\b/],
  ['2010s', /\b(2010|2010s|10s|annees? 2010)\b/],
  ['2020s', /\b(2020|2020s|20s|annees? 2020|recents?|recentes?|actuels?|actuelles?|du moment|nouveautes?|new|latest|2023|2024|2025|2026)\b/],
];

const MOOD_RULES: [string, RegExp][] = [
  ['motivation', /\b(motiv\w*|pousse\w*|booste?\w*|hype|gagne\w*|determin\w*|depasse\w*|pump\w*|push|warrior|guerrier|mental|gnaque|niaque|force)\b/],
  ['energie', /\b(energ\w*|patate|peche|banger\w*|fort|intense|puissant\w*|rapide\w*|vite|sprint\w*|hard|bourrin\w*|ca envoie|qui envoie|qui tabasse|tabasse|fast|loud)\b/],
  ['detente', /\b(calme\w*|chill\w*|doux|douce\w*|relax\w*|tranquille\w*|tranquilou|detente|detendu\w*|zen|recup\w*|calm|soft|slow|lente?s?|cool|apaise\w*|posee?|reposant\w*|ballades?|love)\b/],
  ['focus', /\b(focus\w*|concentr\w*|deep|zone|dans ma bulle|bulle|serieux)\b/],
  ['fun', /\b(fun|danse\w*|dancing|fete\w*|soiree\w*|party|kiff\w*|happy|joyeu\w*|gag|drole\w*|marrant\w*|delire\w*|ambiance|sourire)\b/],
];

function matchAll(text: string, rules: [string, RegExp][]): string[] {
  return rules.filter(([, re]) => re.test(text)).map(([id]) => id);
}

/** Keyword parser: "R&B hip-hop années 2000" → { genres: ['rnb','rap-us'], eras: ['2000s'], moods: [] }. */
export function localParseMusicPrompt(text: string): MusicPrefs {
  const t = normalizeText(text ?? '');
  const genres = matchAll(t, GENRE_RULES);
  const eras = matchAll(t, ERA_RULES);
  const moods = matchAll(t, MOOD_RULES);
  return {
    prompt: text,
    genres: GENRES.filter((g) => genres.includes(g)),
    eras: ERAS.filter((e) => eras.includes(e)),
    moods: MOODS.filter((m) => moods.includes(m)),
  };
}

/** Keep only known ids (e.g. an LLM answer); null if the shape is wrong. */
export function sanitizePrefs(x: unknown, prompt?: string): MusicPrefs | null {
  if (!x || typeof x !== 'object') return null;
  const o = x as Record<string, unknown>;
  const pick = (v: unknown, allowed: readonly string[]) =>
    Array.isArray(v) ? allowed.filter((a) => v.map((s) => String(s).toLowerCase()).includes(a)) : [];
  if (!Array.isArray(o.genres) && !Array.isArray(o.eras) && !Array.isArray(o.moods)) return null;
  return {
    prompt: prompt ?? (typeof o.prompt === 'string' ? o.prompt : undefined),
    genres: pick(o.genres, GENRES),
    eras: pick(o.eras, ERAS),
    moods: pick(o.moods, MOODS),
  };
}

/** True when the prefs say nothing (parser did not understand). */
export function isEmptyPrefs(p: MusicPrefs): boolean {
  return !p.genres.length && !p.eras.length && !p.moods.length;
}
