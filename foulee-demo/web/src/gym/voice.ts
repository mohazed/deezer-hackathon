// Coach lines for the gym session: reads a coach voice.json (CONTRACT schema), decodes the gym_* clips,
// and falls back to French speechSynthesis text for anything missing (works fully offline).
import type { VoiceLine } from '../engine/types';

const BASE = import.meta.env.BASE_URL ?? '/';

export const GYM_LINE_IDS = [
  'gym_countdown',
  'gym_set_start',
  'gym_set_end',
  'gym_rest_start',
  'gym_rest_nudge_1',
  'gym_rest_nudge_2',
  'gym_rest_nudge_3',
  'gym_rest_10s',
  'gym_exercise_done',
  'gym_session_done',
  'gym_pause',
  'gym_resume',
] as const;

export const GYM_FALLBACK_TEXT: Record<string, string> = {
  gym_countdown: 'Dix secondes. Mets-toi en place, respire, on y va.',
  gym_set_start: "C'est parti !",
  gym_set_end: 'Série terminée, bien joué.',
  gym_rest_start: 'Bien joué. Repos, respire.',
  gym_rest_nudge_1: 'Respire bien, détends les épaules.',
  gym_rest_nudge_2: "Bois un coup, la prochaine série arrive.",
  gym_rest_nudge_3: 'On se remotive, tu vas tout donner.',
  gym_rest_10s: 'Plus que dix secondes, on se remotive !',
  gym_exercise_done: 'Exercice terminé ! Grosse pause, tu l’as méritée.',
  gym_session_done: 'Séance terminée. Énorme travail, je suis fier de toi.',
  gym_pause: 'Pause. Je t’attends.',
  gym_resume: 'On reprend. Dix secondes.',
};

export interface GymVoiceLine {
  id: string;
  text: string;
  buffer: AudioBuffer | null;
  lang: 'fr' | 'en';
}

export interface GymVoice {
  lang: 'fr' | 'en';
  source: 'coach' | 'speech';
  get(id: string): GymVoiceLine | null;
}

function guessLang(text: string): 'fr' | 'en' {
  return /\b(the|you|your|let's|it|now|go|rest|breathe|ten|seconds?)\b/i.test(text) && !/[éèàùç]/.test(text) ? 'en' : 'fr';
}

function abs(path: string): string {
  if (/^(https?:|blob:|data:|\/)/.test(path)) return path;
  return BASE + path;
}

async function fetchJson(u: string): Promise<{ lines?: VoiceLine[] } | null> {
  try {
    const r = await fetch(u, { cache: 'no-store' });
    if (!r.ok) return null;
    const t = await r.text();
    if (t.trimStart().startsWith('<')) return null; // Vite SPA fallback
    return JSON.parse(t);
  } catch {
    return null;
  }
}

async function fetchAudio(candidates: string[], dec: BaseAudioContext): Promise<AudioBuffer | null> {
  for (const u of candidates) {
    try {
      const r = await fetch(u);
      if (!r.ok) continue;
      const type = r.headers.get('content-type') ?? '';
      if (type.includes('text/html')) continue;
      const buf = await r.arrayBuffer();
      return await dec.decodeAudioData(buf);
    } catch {
      /* try next */
    }
  }
  return null;
}

/** Text-only voice (speechSynthesis) used until the coach clips are loaded. */
export function fallbackGymVoice(): GymVoice {
  return {
    lang: 'fr',
    source: 'speech',
    get(id) {
      const text = GYM_FALLBACK_TEXT[id];
      return text ? { id, text, buffer: null, lang: 'fr' } : null;
    },
  };
}

export async function loadGymVoice(voiceUrl: string): Promise<GymVoice> {
  const jsonUrl = abs(voiceUrl);
  const data = await fetchJson(jsonUrl);
  const dir = jsonUrl.slice(0, jsonUrl.lastIndexOf('/') + 1);
  const byId = new Map<string, GymVoiceLine>();
  const lines = (data?.lines ?? []).filter((l) => (GYM_LINE_IDS as readonly string[]).includes(l.id));
  let dec: BaseAudioContext | null = null;
  try {
    dec = new OfflineAudioContext(2, 1, 44100);
  } catch {
    dec = null;
  }
  await Promise.all(
    lines.map(async (l) => {
      const f = l.file ?? '';
      // Files are usually relative to the public root ("audio/coaches/x/…"); a bare name is relative to voice.json.
      const candidates = f.includes('/') ? [abs(f), dir + f.split('/').pop()] : [dir + f, abs(f)];
      const buffer = dec && f ? await fetchAudio(candidates, dec) : null;
      byId.set(l.id, { id: l.id, text: l.text, buffer, lang: guessLang(l.text) });
    }),
  );
  const decoded = [...byId.values()].filter((l) => l.buffer).length;
  const lang = byId.size ? guessLang([...byId.values()].map((l) => l.text).join(' ')) : 'fr';
  return {
    lang,
    source: decoded > 0 ? 'coach' : 'speech',
    get(id) {
      const hit = byId.get(id);
      if (hit) return hit;
      const text = GYM_FALLBACK_TEXT[id];
      return text ? { id, text, buffer: null, lang: 'fr' } : null;
    },
  };
}
