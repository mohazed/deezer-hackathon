// Coach lines for the gym session: reads a coach voice.json (CONTRACT schema), decodes the gym_* clips,
// and falls back to French speechSynthesis text for anything missing (works fully offline).
import type { VoiceLine } from '../engine/types';
import { LinePicker } from '../script/variety';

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

/** Offline speech lines (French), several per id: one is picked at random, never the last ones. */
export const GYM_FALLBACK_TEXT: Record<string, string[]> = {
  gym_countdown: ['Dix secondes. Mets-toi en place, respire, on y va.', 'Dix secondes. En place, on attaque.', 'Dix secondes. Respire, concentre-toi.', 'Dix secondes avant la première série.'],
  gym_set_start: ["C'est parti !", 'Allez, on y va !', 'Série lancée !', 'À toi de jouer !', 'Go !'],
  gym_set_end: ['Série terminée, bien joué.', 'Série validée, respire.', 'Propre ! Tu peux poser.', "C'est fait, beau travail.", 'Bien joué, souffle un peu.'],
  gym_rest_start: ['Bien joué. Repos, respire.', 'Repos. Bois une gorgée.', 'Pause méritée, relâche les épaules.', 'Bravo. Récupère bien.', 'Repos, respire par le nez.'],
  gym_rest_nudge_1: ['Respire bien, détends les épaules.', 'Secoue les bras, reste chaud.', 'Souffle long, ça revient.'],
  gym_rest_nudge_2: ['Bois un coup, la prochaine série arrive.', 'Visualise la prochaine série.', 'Reste concentré, ça arrive.'],
  gym_rest_nudge_3: ['On se remotive, tu vas tout donner.', 'Lève-toi, deux grandes respirations.', 'Prépare-toi, on y retourne bientôt.'],
  gym_rest_10s: ['Plus que dix secondes, on se remotive !', 'Dix secondes, mets-toi en place.', 'Dix secondes, mains en place.', 'Dix secondes, dernière inspiration.'],
  gym_exercise_done: ['Exercice terminé ! Grosse pause, tu l’as méritée.', 'Exercice bouclé, bravo !', 'Un exercice de moins ! Prépare le suivant.', 'Terminé ! Belle constance.'],
  gym_session_done: ['Séance terminée. Énorme travail, je suis fier de toi.', 'Séance bouclée ! Étire-toi, bois, mange.', "C'est fini ! Tu as tout donné.", 'Bravo, séance validée. Repose-toi bien.'],
  gym_pause: ['Pause. Je t’attends.', 'Pause, prends ton temps.', 'On fait une pause.', 'Je t’attends, respire.'],
  gym_resume: ['On reprend. Dix secondes.', "C'est reparti !", 'On y retourne.', 'Reprise, mets-toi en place.'],
};
const baseId = (id: string) => id.replace(/~\d+$/, '');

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

function fallbackLine(id: string, picker: LinePicker): GymVoiceLine | null {
  const texts = GYM_FALLBACK_TEXT[id];
  return texts?.length ? { id, text: picker.pick(`fallback:${id}`, texts), buffer: null, lang: 'fr' } : null;
}

/** Text-only voice (speechSynthesis) used until the coach clips are loaded. */
export function fallbackGymVoice(rng: () => number = Math.random): GymVoice {
  const picker = new LinePicker(rng);
  return {
    lang: 'fr',
    source: 'speech',
    get: (id) => fallbackLine(id, picker),
  };
}

export async function loadGymVoice(voiceUrl: string, rng: () => number = Math.random): Promise<GymVoice> {
  const picker = new LinePicker(rng);
  const jsonUrl = abs(voiceUrl);
  const data = await fetchJson(jsonUrl);
  const dir = jsonUrl.slice(0, jsonUrl.lastIndexOf('/') + 1);
  const byId = new Map<string, GymVoiceLine>();
  // `<id>~<n>` lines are extra recorded variants of `<id>`
  const lines = (data?.lines ?? []).filter((l) => (GYM_LINE_IDS as readonly string[]).includes(baseId(l.id)));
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
      // recorded variants first (random, never the last ones), then the offline speech lines
      const recorded = [...byId.values()].filter((l) => baseId(l.id) === id);
      const real = recorded.filter((l) => l.buffer);
      const pool = real.length ? real : recorded;
      if (pool.length) return picker.pick(id, pool);
      return fallbackLine(id, picker);
    },
  };
}
