// Session script: what the coach + DJ say, written from the session itself (tracks, exercises, sets, goal).
// Pure functions (no audio, no network) so they can be unit-tested. Rendered by ./render.ts with Gradium.
//
// Two voices in one character:
//  - the COACH coaches for real: names the exercise, the set, reps and load, gives one technique cue,
//    tells you what comes next during the rest, runs your goal (cadence, km).
//  - the DJ owns the music: in the gym it names the track of each set.
// Run sessions: the coach talks ONLY on a pace change (recovery/effort switch, sprint over, runner
// drifting off the beat, music following a faster/slower runner) and at each kilometre. No DJ intros,
// no artist/track names, nothing on a same-pace track change (see src/coach/policy.ts for the gate).
// Line keys (consumed by the run engine and the gym session):
//   djg@<trackId>           short DJ line after a gym set starts on that track
//   <id>~<n>                coach variants for a run line (recup_start, recup_end, sprint_end,
//                           rhythm_warning_slow/_fast, slowing_beat, speeding_beat,
//                           run_target_cadence_<spm>) and for gym_set_end / gym_pause / gym_resume;
//                           players pick one at random, never one of the last few (./variety.ts)
//   km_<n>                  km milestone (goal aware)
//   gym_set_start:<ex>:<set>, gym_rest_start:<ex>:<set>, gym_set_end:<ex>:<set>, gym_rest_10s:<ex>:<set>
//   gym_exercise_done:<nextEx>, gym_rest_nudge_<k>:<ex>, gym_session_done, gym_countdown, welcome
import type { Track } from '../engine/types';
import type { ExercisePlan, RunGoal } from '../session/types';
import { bankFor, type Situation } from './lines';
import { LinePicker, sample, type Rng } from './variety';

export interface ScriptLine {
  key: string;
  text: string;
  role: 'coach' | 'artist';
}

type Lang = 'fr' | 'en';
type Style = 'hype' | 'tender' | 'drill' | 'buddy' | 'commentator' | 'zen' | 'rapper' | 'granny' | 'philo' | 'announcer';

export interface Persona {
  lang: Lang;
  style: Style;
  /** How they call you. */
  call: string[];
  /** Short exclamations. */
  wow: string[];
}

export const PERSONAS: Record<string, Persona> = {
  'hype-us': { lang: 'en', style: 'hype', call: ['fam', 'champ', 'my guy'], wow: ["Let's go!", 'Ayy!', "That's what I'm talking about!"] },
  sergent: { lang: 'en', style: 'drill', call: ['soldier', 'recruit', 'private'], wow: ['Move!', 'Outstanding!', 'Hooah!'] },
  commentateur: { lang: 'en', style: 'commentator', call: ['folks', 'ladies and gentlemen'], wow: ['Unbelievable!', 'What a performance!', 'Oh my!'] },
  'rappeur-egotrip': { lang: 'en', style: 'rapper', call: ['young legend', 'superstar'], wow: ['Sheesh!', 'Too easy!', 'Certified!'] },
  'speaker-salle': { lang: 'en', style: 'announcer', call: ['contender', 'champion'], wow: ['Ding ding!', 'Round won!', 'What a fighter!'] },
  'grande-soeur': { lang: 'fr', style: 'tender', call: ['mon bébé', 'les bébés', 'ma star'], wow: ['Voilà !', 'Trop fière !', 'Magnifique !'] },
  'pote-quartier': { lang: 'fr', style: 'buddy', call: ['frérot', 'mon reuf', 'gros'], wow: ['Wesh !', 'Validé !', 'Propre !'] },
  zen: { lang: 'fr', style: 'zen', call: ['', ''], wow: ['Très bien.', 'Parfait.', 'Belle énergie.'] },
  mamie: { lang: 'fr', style: 'granny', call: ['mon chéri', 'mon trésor', 'mon petit'], wow: ['Oh là là !', 'Bravo mon chéri !', 'Que tu es fort !'] },
  'prof-philo': { lang: 'fr', style: 'philo', call: ['cher élève', 'jeune stoïcien'], wow: ['Admirable.', 'Sublime.', 'Voilà la volonté.'] },
  eric: { lang: 'fr', style: 'philo', call: ['ami', 'citoyen'], wow: ['Voilà.', 'Bien.', 'C\'est cela.'] },
  tibo: { lang: 'fr', style: 'buddy', call: ['mon gars', 'champion'], wow: ['Allez !', 'On est parti !', 'Propre !'] },
};

export function personaFor(coachId: string, lang?: Lang): Persona {
  const base = PERSONAS[coachId.replace(/^custom-/, '')] ?? PERSONAS['hype-us'];
  return lang && lang !== base.lang ? { ...base, lang } : base;
}

// ---------------------------------------------------------------- helpers
/** Deterministic pick (DJ lines): the same track reads the same. Coach lines use ./lines.ts banks + ./variety.ts. */
function hash(s: string): number {
  let h = 2166136261;
  for (let i = 0; i < s.length; i++) h = Math.imul(h ^ s.charCodeAt(i), 16777619);
  return h >>> 0;
}
const pick = <T,>(arr: T[], seed: string): T => arr[hash(seed) % arr.length];
const call = (p: Persona, seed: string) => {
  const c = pick(p.call, seed);
  return c ? `, ${c}` : '';
};

/** "Lose Yourself (From 8 Mile) [2016 Remaster]" → "Lose Yourself". */
export function cleanTitle(t: string): string {
  return t
    .replace(/\s*[([].*?[)\]]/g, '')
    .replace(/\s+-\s+.*$/, '')
    .trim() || t;
}
export function cleanArtist(a: string): string {
  return a.split(/,|&| feat\.| ft\./i)[0].trim();
}
const cad = (t: Track) => Math.round(t.bpm * (t.stepsPerBeat ?? 2));

const ERA: Record<Lang, Record<string, string>> = {
  fr: { '90s': 'un classique des années 90', '2000s': 'un tube des années 2000', '2010s': 'un hit des années 2010', '2020s': 'du tout frais' },
  en: { '90s': 'a 90s classic', '2000s': 'a 2000s anthem', '2010s': 'a 2010s banger', '2020s': 'fresh off the press' },
};
const GENRE: Record<Lang, Record<string, string>> = {
  fr: { 'rap-us': 'du rap US', 'rap-fr': 'du rap français', rnb: 'du R&B', pop: 'de la pop', electro: "de l'électro", rock: 'du rock' },
  en: { 'rap-us': 'hip-hop', 'rap-fr': 'French rap', rnb: 'R&B', pop: 'pop', electro: 'electro', rock: 'rock' },
};
function flavor(t: Track, lang: Lang): string {
  const era = t.era ? ERA[lang][t.era] : '';
  const g = t.genre ? GENRE[lang][t.genre] : '';
  return era || g;
}

// ---------------------------------------------------------------- DJ (run)
/**
 * DJ intro naming a track (artist, title, cadence). No longer part of the run script: the coach does not
 * talk about the music during a run (the engine's talk policy mutes `dj@` lines). Kept for callers.
 */
export function djRunLine(p: Persona, t: Track): string {
  const T = cleanTitle(t.title);
  const A = cleanArtist(t.artist);
  const c = cad(t);
  const f = flavor(t, p.lang);
  const hot = t.energy >= 0.7;
  const s = `dj${t.id}`;
  if (p.lang === 'fr') {
    const tail = hot
      ? pick(['Ça envoie, accroche-toi au kick.', 'Gros son, on monte le volume dans les jambes.', 'Laisse le beat te tirer.'], s + 'h')
      : pick(['Pose tes appuis sur la caisse claire.', 'Un pas, un temps. Simple.', 'On se cale et on respire.'], s + 'c');
    const byStyle: Record<string, string[]> = {
      tender: [`${A}, ${T}. ${c} pas minute, je l'ai choisi pour toi${call(p, s)}. ${tail}`, `Écoute-moi ça : ${T}, de ${A}. ${f ? f[0].toUpperCase() + f.slice(1) + ', ' : ''}${c} pas minute. ${tail}`],
      buddy: [`Wesh, ${T} de ${A} ! ${c} pas minute, c'est ton tempo${call(p, s)}. ${tail}`, `Là je te mets ${A}, ${T}. ${f ? f[0].toUpperCase() + f.slice(1) + '. ' : ''}${c} à la minute, tu suis.`],
      zen: [`${T}, de ${A}. ${c} pas par minute. Laisse la musique porter tes pas.`, `Voici ${A}. ${T}. Respire sur quatre temps, pose les pieds sur le temps.`],
      granny: [`Oh, celle-là je la connais : ${T}, de ${A} ! ${c} pas minute${call(p, s)}, pas plus vite hein.`, `${A}, ${T}. ${f ? f[0].toUpperCase() + f.slice(1) + '. ' : ''}Mets bien tes pas sur la musique${call(p, s)}.`],
      philo: [`${T}, de ${A}. ${c} pas minute. Nietzsche disait : sans musique, la vie serait une erreur. Cours en conséquence.`, `${A}, ${T}. Le rythme est une discipline librement consentie. ${c} pas minute.`],
    };
    return pick(byStyle[p.style] ?? byStyle.buddy, s);
  }
  const tail = hot
    ? pick(['Ride that kick drum.', 'This one hits, let it pull you.', 'Big drop coming, stay with it.'], s + 'h')
    : pick(['Land every step on the snare.', 'One step, one beat. Easy.', 'Smooth and steady on this one.'], s + 'c');
  const byStyle: Record<string, string[]> = {
    hype: [`${A}! ${T}! ${c} steps a minute, that's your pocket${call(p, s)}. ${tail}`, `Yo, DJ on the decks: ${T} by ${A}. ${f ? f[0].toUpperCase() + f.slice(1) + '. ' : ''}${c} a minute. ${tail}`],
    drill: [`New cadence, ${c}. ${A}, ${T}. You will match it${call(p, s)}. ${tail}`, `${T}, ${A}. ${c} steps per minute. That is an order!`],
    commentator: [`And the DJ goes to ${A}, ${T}! ${c} steps a minute, ${f || 'a bold choice'}. ${tail}`, `${T} from ${A} hits the speakers, folks! ${c} per minute, can our runner hold it?`],
    rapper: [`${T}, ${A}. But honestly, the real star on this track? You. ${c} a minute. ${tail}`, `Spinning ${A}, ${T}. ${c} steps, cooking like a platinum record. ${tail}`],
    announcer: [`In the speakers, weighing in at ${c} steps a minute: ${A}! ${T}! ${tail}`, `Next round soundtrack: ${T}, by ${A}. ${c} a minute. ${tail}`],
  };
  return pick(byStyle[p.style] ?? byStyle.hype, s);
}

// ---------------------------------------------------------------- variety (phrase banks, see ./lines.ts)
/** Random source + per-situation no-recent-repeat memory shared by the lines of one script. */
export interface VarietyCtx {
  rng: Rng;
  pk: LinePicker;
}
export const varietyCtx = (rng: Rng = Math.random): VarietyCtx => ({ rng, pk: new LinePicker(rng) });

export interface PhraseVars {
  tc?: number | null;
  n?: number;
  left?: number;
  pace?: string;
  goal?: string;
  ex?: string;
}

const PH = /\{(call|wow|tc|n|left|pace|goal|ex)\}/g;
const rnd = <T,>(arr: readonly T[], rng: Rng): T => arr[Math.floor(rng() * arr.length)];

/** Fill one template; null when it needs a value we don't have (e.g. {left} without a goal). */
function fill(p: Persona, tpl: string, v: PhraseVars, rng: Rng): string | null {
  let missing = false;
  const out = tpl.replace(PH, (_, k: string) => {
    if (k === 'call') {
      const c = rnd(p.call, rng);
      return c ? `, ${c}` : '';
    }
    if (k === 'wow') return rnd(p.wow, rng);
    const x = v[k as keyof PhraseVars];
    if (x == null || x === '') missing = true;
    return String(x ?? '');
  });
  if (missing) return null;
  const t = out
    .replace(/\s+/g, ' ')
    .replace(/\s+([,.])/g, '$1')
    .replace(/\b1 (kilomètre|kilometre|borne)s\b/g, '1 $1') // "1 kilomètres" → "1 kilomètre"
    .replace(/\bEt de 1\b/g, "Et d'un")
    .trim();
  return t.charAt(0).toUpperCase() + t.slice(1);
}

/** Templates of a situation usable with these values; with `prefer`, those using one of these placeholders first. */
function templates(p: Persona, sit: Situation, v: PhraseVars, prefer: string[] = []): string[] {
  const all = bankFor(p.style, p.lang)[sit].filter((t) => [...t.matchAll(PH)].every(([, k]) => k === 'call' || k === 'wow' || (v[k as keyof PhraseVars] ?? '') !== ''));
  const pref = prefer.length ? all.filter((t) => prefer.some((k) => t.includes(`{${k}}`))) : [];
  return pref.length ? pref : all;
}

/** Every variant of a situation for this persona, filled (distinct). */
export function phraseVariants(p: Persona, sit: Situation, v: PhraseVars = {}, rng: Rng = Math.random, prefer?: string[]): string[] {
  return [...new Set(templates(p, sit, v, prefer).map((t) => fill(p, t, v, rng)).filter((t): t is string => !!t))];
}

/** One variant, random but never one of the last few used for this situation in `ctx`. */
export function phrase(p: Persona, sit: Situation, v: PhraseVars = {}, ctx: VarietyCtx = varietyCtx(), prefer?: string[]): string {
  const ts = templates(p, sit, v, prefer);
  if (!ts.length) return '';
  return fill(p, ctx.pk.pick(sit, ts), v, ctx.rng) ?? '';
}

// ---------------------------------------------------------------- coach (run)
/** Run line ids (engine keys `<id>~<n>`) and the phrase situation each one says. */
export const RUN_SITUATIONS = {
  recup_start: 'recup_start',
  recup_end: 'recup_end',
  sprint_end: 'sprint_end',
  speeding_beat: 'pace_up',
  slowing_beat: 'pace_down',
  rhythm_warning_slow: 'drift_slow',
  rhythm_warning_fast: 'drift_fast',
} as const satisfies Record<string, Situation>;
export type RunLineId = keyof typeof RUN_SITUATIONS;
type RunVariants = Record<RunLineId, string[]>;

/**
 * Rendered variants per run situation and session. The engine picks among them at random without
 * repeating the last ones; a fresh random subset is drawn every session, so over several runs the coach
 * uses the whole bank while a session stays at ~4 renders per situation (Gradium requests at start).
 */
export const RUN_VARIANTS_PER_SESSION = 4;

/** All variants (count = Infinity) or a random `count` of them, per run line id. */
export function runCoachVariants(p: Persona, targetCadence: number | null, opts: { rng?: Rng; count?: number } = {}): RunVariants {
  const rng = opts.rng ?? Math.random;
  const v: PhraseVars = { tc: targetCadence };
  const out = {} as RunVariants;
  for (const [id, sit] of Object.entries(RUN_SITUATIONS) as [RunLineId, Situation][]) {
    const all = phraseVariants(p, sit, v, rng);
    out[id] = opts.count == null ? all : sample(all, opts.count, rng);
  }
  return out;
}

/** Target-cadence announcement variants (engine key `run_target_cadence_<tc>~<n>`). */
export function targetVariants(p: Persona, tc: number, opts: { rng?: Rng; count?: number } = {}): string[] {
  const all = phraseVariants(p, 'target', { tc }, opts.rng);
  return opts.count == null ? all : sample(all, opts.count, opts.rng);
}

function goalText(p: Persona, goal: RunGoal | null): string {
  if (!goal) return '';
  return p.lang === 'fr' ? `${goal.distanceKm} km en ${goal.targetMin} minutes` : `${goal.distanceKm} K in ${goal.targetMin} minutes`;
}

export function welcomeLine(p: Persona, goal: RunGoal | null, ctx: VarietyCtx = varietyCtx()): string {
  return phrase(p, 'welcome', { goal: goalText(p, goal) }, ctx, goal ? ['goal'] : []);
}

export function kmLine(p: Persona, n: number, goal: RunGoal | null, ctx: VarietyCtx = varietyCtx()): string {
  if (!goal) return phrase(p, 'km', { n }, ctx);
  const left = Math.max(0, goal.distanceKm - n);
  if (left === 0) return phrase(p, 'km_goal', { n: goal.distanceKm }, ctx);
  const pace = goal.targetMin / goal.distanceKm;
  const pm = Math.floor(pace);
  const ps = Math.round((pace - pm) * 60);
  const tp = p.lang === 'fr' ? (ps ? `${pm} minutes ${ps}` : `${pm} minutes`) : ps ? `${pm}:${String(ps).padStart(2, '0')}` : `${pm} minutes`;
  return phrase(p, 'km', { n, left: Math.round(left * 10) / 10, pace: tp }, ctx);
}

// ---------------------------------------------------------------- gym
/** One technique cue per exercise family (FR, EN). */
const CUES: [RegExp, string, string][] = [
  [/sled push/i, 'Bras tendus, corps à 45 degrés, petits pas puissants.', 'Arms locked, body at 45, short powerful steps.'],
  [/sled pull/i, 'Tu recules, hanches basses, main sur main sans t’arrêter.', 'Sit back, hips low, hand over hand, no pauses.'],
  [/squat/i, 'Genoux dans l’axe des pieds, poitrine haute, tu pousses le sol.', 'Knees over toes, chest up, push the floor away.'],
  [/couché|bench/i, 'Omoplates serrées, pieds ancrés, la barre descend au sternum.', 'Shoulder blades pinned, feet planted, bar to the sternum.'],
  [/incliné/i, 'Coudes à 45 degrés, tu contrôles la descente.', 'Elbows at 45, control the way down.'],
  [/militaire|overhead/i, 'Fessiers serrés, gainage, la tête passe sous la barre.', 'Squeeze the glutes, brace, head through at the top.'],
  [/soulevé|deadlift|roumain/i, 'Dos plat, la barre frôle les cuisses, ce sont les hanches qui travaillent.', 'Flat back, bar close to the legs, it is all hips.'],
  [/rowing barre|rowing haltère/i, 'Tu tires avec le coude, pas avec la main. Pause en haut.', 'Pull with the elbow, not the hand. Pause at the top.'],
  [/^rowing$/i, 'Jambes, buste, bras. Puis bras, buste, jambes. Longues tirées.', 'Legs, body, arms. Then arms, body, legs. Long strokes.'],
  [/traction|tirage|pull/i, 'Poitrine vers la barre, épaules basses, descente lente.', 'Chest to the bar, shoulders down, slow on the way down.'],
  [/pompe|push-up/i, 'Corps gainé comme une planche, coudes près du corps.', 'Body tight like a plank, elbows tucked.'],
  [/dips/i, 'Buste légèrement penché, tu descends à 90 degrés.', 'Lean slightly forward, down to 90 degrees.'],
  [/fente|lunge/i, 'Grand pas, genou arrière qui frôle le sol, buste droit.', 'Long step, back knee kisses the floor, torso tall.'],
  [/hip thrust/i, 'Menton rentré, tu serres les fessiers une seconde en haut.', 'Chin tucked, squeeze the glutes one second at the top.'],
  [/presse/i, 'Bas du dos collé au dossier, tu ne verrouilles pas les genoux.', 'Lower back glued to the pad, never lock the knees.'],
  [/curl/i, 'Coudes fixes, pas d’élan, descente contrôlée.', 'Elbows pinned, no swinging, slow negative.'],
  [/triceps|extension/i, 'Coudes collés, tu verrouilles en bas.', 'Elbows tight, lock out at the bottom.'],
  [/latérales/i, 'Légère flexion des coudes, tu montes jusqu’aux épaules, pas plus.', 'Soft elbows, raise to shoulder height, no higher.'],
  [/face pull/i, 'Tu tires vers le front, coudes hauts, pouces vers l’arrière.', 'Pull to the forehead, elbows high, thumbs back.'],
  [/mollet/i, 'Amplitude complète, pause en haut.', 'Full range, pause at the top.'],
  [/gainage|plank/i, 'Fessiers serrés, nombril rentré, tu respires calmement.', 'Glutes tight, belly in, breathe slow.'],
  [/skierg/i, 'Bras tendus en haut, tu casses aux hanches et tu tires jusqu’aux cuisses.', 'Arms long, hinge at the hips, pull down to the thighs.'],
  [/burpee/i, 'Poitrine au sol, saut loin, atterrissage souple. Respire à chaque saut.', 'Chest down, jump far, land soft. Breathe every rep.'],
  [/farmers|carry/i, 'Épaules basses, gainage, pas rapides et courts.', 'Shoulders down, brace, quick short steps.'],
  [/sandbag/i, 'Sac haut sur les épaules, genou au sol à chaque fente.', 'Bag high on the shoulders, knee touches every rep.'],
  [/wall ball/i, 'Squat complet, et tu utilises les jambes pour lancer, pas les bras.', 'Full squat, throw with the legs, not the arms.'],
  [/^run$|course/i, 'Allure contrôlée, tu gardes du jus pour la station suivante.', 'Controlled pace, save some gas for the next station.'],
];

export function cueFor(name: string, lang: Lang): string {
  const hit = CUES.find(([re]) => re.test(name));
  if (!hit) return lang === 'fr' ? 'Mouvement propre avant la charge.' : 'Clean reps before heavy reps.';
  return lang === 'fr' ? hit[1] : hit[2];
}

function workLabel(e: ExercisePlan, lang: Lang): string {
  if (e.distanceLabel) {
    const d = e.distanceLabel.trim();
    const km = d.match(/^([\d.,]+)\s*km$/i);
    if (km) return lang === 'fr' ? `${km[1]} kilomètre${Number(km[1]) > 1 ? 's' : ''}` : `${km[1]} kilometer${Number(km[1]) > 1 ? 's' : ''}`;
    const m = d.match(/^([\d.,]+)\s*m$/i);
    if (m) return lang === 'fr' ? `${m[1]} mètres` : `${m[1]} meters`;
    return d;
  }
  if (e.durationSec) return lang === 'fr' ? `${e.durationSec} secondes` : `${e.durationSec} seconds`;
  const reps = e.reps === 'AMRAP' ? (lang === 'fr' ? 'max de répétitions' : 'max reps') : e.reps != null ? `${e.reps} ${lang === 'fr' ? 'reps' : 'reps'}` : '';
  const load = e.loadKg ? (lang === 'fr' ? ` à ${e.loadKg} kilos` : ` at ${e.loadKg} kilos`) : '';
  return `${reps}${load}`.trim();
}
const secLabel = (s: number, lang: Lang) => {
  const m = Math.floor(s / 60);
  const mm = `${m} minute${m >= 2 ? 's' : ''}`;
  if (s >= 60 && s % 60 === 0) return mm;
  if (s > 60) return `${mm} ${s % 60}`;
  return lang === 'fr' ? `${s} secondes` : `${s} seconds`;
};
const lower = (t: string) => t.charAt(0).toLowerCase() + t.slice(1);
/** "Station 3 sur 8" for Hyrox stations. */
function stationTag(plan: ExercisePlan[], ex: number, lang: Lang): string {
  const kind = plan[ex].kind;
  if (kind !== 'station' && kind !== 'run') return '';
  const st = plan.filter((e) => e.kind === kind);
  const i = st.indexOf(plan[ex]);
  if (st.length < 2) return '';
  const what = kind === 'run' ? (lang === 'fr' ? 'Course' : 'Run') : 'Station';
  return lang === 'fr' ? `${what} ${i + 1} sur ${st.length}. ` : `${what} ${i + 1} of ${st.length}. `;
}
const RUN_CUES: [string, string][] = [
  ['Allure contrôlée, tu gardes du jus pour la station suivante.', 'Controlled pace, save some gas for the next station.'],
  ['Les jambes brûlent, c’est normal. Petits pas, respire en trois temps.', 'Legs are burning, that is normal. Short steps, breathe in threes.'],
  ['Profite de la course pour faire redescendre le cœur.', 'Use this run to bring the heart rate down.'],
  ['Relâche les mains et les épaules, laisse la musique te porter.', 'Loose hands, loose shoulders, let the music carry you.'],
];

export function setStartLine(p: Persona, plan: ExercisePlan[], ex: number, set: number, ctx: VarietyCtx = varietyCtx()): string {
  const e = plan[ex];
  const n = set + 1;
  const w = workLabel(e, p.lang);
  const runIdx = plan.filter((x, i) => x.kind === 'run' && i < ex).length;
  const cue = e.kind === 'run' ? RUN_CUES[runIdx % RUN_CUES.length][p.lang === 'fr' ? 0 : 1] : cueFor(e.name, p.lang);
  const last = n === e.sets && e.sets > 1;
  const tag = stationTag(plan, ex, p.lang);
  const lastBit = last ? ' ' + phrase(p, 'last_set', { ex: e.name }, ctx) : '';
  const fr = p.lang === 'fr';
  const head = e.kind === 'run' && tag ? tag.trim().replace(/\.$/, '') : tag + (e.sets > 1 ? `${e.name}, ${fr ? 'série' : 'set'} ${n} ${fr ? 'sur' : 'of'} ${e.sets}` : e.name);
  return n === 1 ? `${head}. ${w ? w + '. ' : ''}${cue}${lastBit}` : `${head}${w ? ', ' + w : ''}.${lastBit || ' ' + phrase(p, 'set_tail', { ex: e.name }, ctx)}`;
}

/** Said at the start of a rest between two sets of the same exercise (ex/set = the upcoming one). */
export function restStartLine(p: Persona, plan: ExercisePlan[], ex: number, set: number, ctx: VarietyCtx = varietyCtx()): string {
  const e = plan[ex];
  const r = secLabel(e.restAfterSetSec, p.lang);
  const end = phrase(p, 'set_end', { ex: e.name }, ctx);
  const tip = phrase(p, 'rest_tip', { ex: e.name }, ctx);
  const info =
    p.lang === 'fr'
      ? rnd([`Repos ${r}. Prochaine : série ${set + 1} sur ${e.sets} de ${e.name}.`, `${r} de repos, puis la série ${set + 1} sur ${e.sets}.`, `Repos ${r}, ensuite série ${set + 1} sur ${e.sets}.`], ctx.rng)
      : rnd([`Rest ${r}. Next: ${e.name}, set ${set + 1} of ${e.sets}.`, `${r} rest, then set ${set + 1} of ${e.sets}.`, `Rest ${r}, then set ${set + 1} of ${e.sets}.`], ctx.rng);
  return `${end} ${info} ${tip}`;
}

/** Said when an exercise is finished (nextEx = the next exercise). */
export function exerciseDoneLine(p: Persona, plan: ExercisePlan[], doneEx: number, ctx: VarietyCtx = varietyCtx()): string {
  const d = plan[doneEx];
  const nx = plan[doneEx + 1];
  if (!nx) return '';
  const r = secLabel(d.restAfterExerciseSec, p.lang);
  const w = workLabel(nx, p.lang);
  const cheer = phrase(p, 'ex_done', { ex: d.name }, ctx);
  if (p.lang === 'fr') {
    return `${d.name}, terminé ! ${cheer} ${r} de pause. Ensuite : ${nx.name}${nx.sets > 1 ? `, ${nx.sets} séries${w ? ` de ${w}` : ''}` : w ? `, ${w}` : ''}. Prépare ton poste.`;
  }
  return `${d.name}, done! ${cheer} ${r} break. Up next: ${nx.name}${nx.sets > 1 ? `, ${nx.sets} sets${w ? ` of ${w}` : ''}` : w ? `, ${w}` : ''}. Set up your station.`;
}

export function rest10Line(p: Persona, plan: ExercisePlan[], ex: number, set: number, ctx: VarietyCtx = varietyCtx()): string {
  const e = plan[ex];
  const go = phrase(p, 'ten_s', { ex: e.name }, ctx);
  if (p.lang === 'fr') return `Dix secondes. ${e.name}${e.sets > 1 ? `, série ${set + 1}` : ''}. ${go}`;
  return `Ten seconds. ${e.name}${e.sets > 1 ? `, set ${set + 1}` : ''}. ${go}`;
}

export function restNudgeLine(p: Persona, plan: ExercisePlan[], ex: number, k: number, ctx: VarietyCtx = varietyCtx()): string {
  const e = plan[ex];
  // the first nudge of a rest replays the technique cue, the others come from the bank
  if (k === 1) return p.lang === 'fr' ? `Visualise la prochaine série : ${lower(cueFor(e.name, p.lang))}` : `Picture the next set: ${lower(cueFor(e.name, p.lang))}`;
  return phrase(p, 'nudge', { ex: e.name }, ctx);
}

export function sessionDoneLine(p: Persona, plan: ExercisePlan[], ctx: VarietyCtx = varietyCtx()): string {
  const sets = plan.reduce((n, e) => n + e.sets, 0);
  const vol = plan.reduce((n, e) => n + (e.loadKg && typeof e.reps === 'number' ? e.loadKg * e.reps * e.sets : 0), 0);
  const end = phrase(p, 'session_done', {}, ctx);
  const c = rnd(p.call, ctx.rng);
  const who = c ? `, ${c}` : '';
  if (p.lang === 'fr') {
    return `Séance terminée${who} ! ${plan.length} exercices, ${sets} séries${vol ? `, ${Math.round(vol / 100) / 10} tonnes soulevées` : ''}. ${end}`;
  }
  return `Session complete${who}! ${plan.length} exercises, ${sets} sets${vol ? `, ${Math.round(vol / 100) / 10} tonnes lifted` : ''}. ${end}`;
}

export function gymCountdownLine(p: Persona, plan: ExercisePlan[], ctx: VarietyCtx = varietyCtx()): string {
  return phrase(p, 'countdown', { ex: plan[0]?.name }, ctx);
}

/** Short DJ tag after a set starts: names the track that plays for this set. */
export function djGymLine(p: Persona, t: Track): string {
  const T = cleanTitle(t.title);
  const A = cleanArtist(t.artist);
  const s = `dg${t.id}`;
  if (p.lang === 'fr') return pick([`Et pour cette série : ${T}, de ${A}.`, `Musique ! ${A}, ${T}.`, `Je te mets ${T}. Allez !`], s);
  return pick([`And for this set: ${T}, by ${A}.`, `Music! ${A}, ${T}.`, `Dropping ${T}. Go!`], s);
}

// ---------------------------------------------------------------- whole scripts
const uniqTracks = (tracks: Track[]) => [...new Map(tracks.map((t) => [t.id, t])).values()];

export interface ScriptOptions {
  /** random source (default Math.random; seed it in tests) */
  rng?: Rng;
  /** rendered variants per run situation (default RUN_VARIANTS_PER_SESSION) */
  perSituation?: number;
}

/** `<id>~<n>` lines, interleaved so every situation gets its first variant before any gets a second. */
function interleave(groups: [string, string[]][]): ScriptLine[] {
  const out: ScriptLine[] = [];
  const max = Math.max(0, ...groups.map(([, t]) => t.length));
  for (let i = 0; i < max; i++) for (const [id, texts] of groups) if (texts[i]) out.push({ key: `${id}~${i}`, text: texts[i], role: 'coach' });
  return out;
}

/**
 * Run script, most urgent first: welcome, a random subset of the pace-change variants (interleaved),
 * km milestones (each a different phrasing). Nothing about the tracks (`tracks` kept for callers).
 */
export function runScript(coachId: string, _tracks: Track[], goal: RunGoal | null, targetCadence: number | null, lang?: Lang, opts: ScriptOptions = {}): ScriptLine[] {
  const p = personaFor(coachId, lang);
  const ctx = varietyCtx(opts.rng);
  const count = opts.perSituation ?? RUN_VARIANTS_PER_SESSION;
  const out: ScriptLine[] = [{ key: 'welcome', text: welcomeLine(p, goal, ctx), role: 'coach' }];
  const v = runCoachVariants(p, targetCadence, { rng: ctx.rng, count });
  const groups: [string, string[]][] = Object.entries(v);
  if (targetCadence != null) groups.unshift([`run_target_cadence_${targetCadence}`, targetVariants(p, targetCadence, { rng: ctx.rng, count })]);
  out.push(...interleave(groups));
  const kms = goal ? Math.ceil(goal.distanceKm) : 5;
  for (let n = 1; n <= kms; n++) out.push({ key: `km_${n}`, text: kmLine(p, n, goal, ctx), role: 'coach' });
  return out;
}

/**
 * Lines that depend on the run-goal target, rendered once it is known (calibration): the target
 * announcement and the drift warnings that can name the cadence.
 */
export function runTargetScript(coachId: string, targetCadence: number, lang?: Lang, opts: ScriptOptions = {}): ScriptLine[] {
  const p = personaFor(coachId, lang);
  const rng = opts.rng ?? Math.random;
  const count = opts.perSituation ?? RUN_VARIANTS_PER_SESSION;
  const v = runCoachVariants(p, targetCadence, { rng, count });
  return interleave([
    [`run_target_cadence_${targetCadence}`, targetVariants(p, targetCadence, { rng, count })],
    ['rhythm_warning_slow', v.rhythm_warning_slow],
    ['rhythm_warning_fast', v.rhythm_warning_fast],
  ]);
}

/** Gym script for the resolved plan: every set start, rest and transition named, phrasing varied. */
export function gymScript(coachId: string, plan: ExercisePlan[], tracks: Track[], lang?: Lang, opts: ScriptOptions = {}): ScriptLine[] {
  const p = personaFor(coachId, lang);
  const ctx = varietyCtx(opts.rng);
  const out: ScriptLine[] = [{ key: 'gym_countdown:0:0', text: gymCountdownLine(p, plan, ctx), role: 'coach' }];
  plan.forEach((e, ex) => {
    for (let s = 0; s < e.sets; s++) {
      out.push({ key: `gym_set_start:${ex}:${s}`, text: setStartLine(p, plan, ex, s, ctx), role: 'coach' });
      if (s + 1 < e.sets) {
        out.push({ key: `gym_rest_start:${ex}:${s + 1}`, text: restStartLine(p, plan, ex, s + 1, ctx), role: 'coach' });
        out.push({ key: `gym_rest_10s:${ex}:${s + 1}`, text: rest10Line(p, plan, ex, s + 1, ctx), role: 'coach' });
      }
    }
    // no rest after this exercise (Hyrox chains run → station): the next set start says it all
    if (ex + 1 < plan.length && e.restAfterExerciseSec > 0) {
      out.push({ key: `gym_exercise_done:${ex + 1}`, text: exerciseDoneLine(p, plan, ex, ctx), role: 'coach' });
      out.push({ key: `gym_rest_10s:${ex + 1}:0`, text: rest10Line(p, plan, ex + 1, 0, ctx), role: 'coach' });
    }
    const rests = (e.sets > 1 && e.restAfterSetSec > 0) || (ex > 0 && plan[ex - 1].restAfterExerciseSec > 0);
    if (rests) for (let k = 1; k <= 3; k++) out.push({ key: `gym_rest_nudge_${k}:${ex}`, text: restNudgeLine(p, plan, ex, k, ctx), role: 'coach' });
  });
  out.push({ key: 'gym_session_done', text: sessionDoneLine(p, plan, ctx), role: 'coach' });
  // lines without a per-set key (set end with no rest after it, pause, resume): a few random variants
  // each, picked at random by the player (src/gym/audio.ts) without repeating the last ones
  const few = (sit: Situation) => sample(phraseVariants(p, sit, {}, ctx.rng), GYM_VARIANTS_PER_SESSION, ctx.rng);
  const generic = interleave([
    ['gym_set_end', few('set_end')],
    ['gym_pause', few('pause')],
    ['gym_resume', few('resume')],
  ]);
  const dj = uniqTracks(tracks)
    .slice(0, 30)
    .map((t): ScriptLine => ({ key: `djg@${t.id}`, text: djGymLine(p, t), role: 'artist' }));
  // what is needed earliest first: countdown, first set, the DJ tags, then the rest in session order
  const [head, rest] = [out.slice(0, 2), out.slice(2)];
  return [...head, ...dj, ...rest, ...generic].filter((l) => l.text);
}

/** Rendered variants per session for the gym lines that have no per-set key (set end, pause, resume). */
export const GYM_VARIANTS_PER_SESSION = 4;
