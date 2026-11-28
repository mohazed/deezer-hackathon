// Session script: what the coach + DJ say, written from the session itself (tracks, exercises, sets, goal).
// Pure functions (no audio, no network) so they can be unit-tested. Rendered by ./render.ts with Gradium.
//
// Two voices in one character:
//  - the COACH coaches for real: names the exercise, the set, reps and load, gives one technique cue,
//    tells you what comes next during the rest, runs your goal (cadence, km).
//  - the DJ owns the music: names each track as it lands (artist, title, cadence, era/genre), explains
//    why it plays now (sprint, recovery, set) and hypes the drop.
// Line keys (consumed by the run engine and the gym session):
//   dj@<trackId>            DJ intro when a track lands during the run
//   djg@<trackId>           short DJ line after a gym set starts on that track
//   sprint_end@<trackId>    sprint over, naming the sprint track
//   recup_start@<trackId>   recovery starts, naming the calm track it switches to
//   <id>~<n>                coach variants for a run line (steady, rhythm_warning, back_on_beat…)
//   km_<n>                  km milestone (goal aware)
//   gym_set_start:<ex>:<set>, gym_rest_start:<ex>:<set>, gym_set_end:<ex>:<set>, gym_rest_10s:<ex>:<set>
//   gym_exercise_done:<nextEx>, gym_rest_nudge_<k>:<ex>, gym_session_done, gym_countdown, welcome
import type { Track } from '../engine/types';
import type { ExercisePlan, RunGoal } from '../session/types';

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
};

export function personaFor(coachId: string, lang?: Lang): Persona {
  const base = PERSONAS[coachId.replace(/^custom-/, '')] ?? PERSONAS['hype-us'];
  return lang && lang !== base.lang ? { ...base, lang } : base;
}

// ---------------------------------------------------------------- helpers
/** Deterministic pick so the same session reads the same, but lines vary between keys. */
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
const wow = (p: Persona, seed: string) => pick(p.wow, seed);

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
/** DJ intro when a track lands in the run: who, what, which cadence, and what to do with it. */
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

export function sprintEndLine(p: Persona, t: Track): string {
  const T = cleanTitle(t.title);
  const s = `se${t.id}`;
  if (p.lang === 'fr') {
    return pick(
      [
        `${wow(p, s)} Sprint bouclé sur ${T}. Maintenant tu souffles par la bouche, épaules basses.`,
        `Et voilà, ${T} t'a fait voler${call(p, s)}. On relâche, on récupère en marchant le temps de deux mesures.`,
      ],
      s,
    );
  }
  return pick(
    [`${wow(p, s)} Sprint done on ${T}. Now breathe out long, drop those shoulders.`, `${T} just made you fly${call(p, s)}. Shake out your arms, settle the breathing.`],
    s,
  );
}

export function recupStartLine(p: Persona, t: Track): string {
  const T = cleanTitle(t.title);
  const A = cleanArtist(t.artist);
  const c = cad(t);
  const s = `rs${t.id}`;
  if (p.lang === 'fr') {
    return pick(
      [`Récup. Je baisse le tempo : ${T}, de ${A}, ${c} pas minute. Inspire 3 pas, expire 3 pas.`, `On redescend${call(p, s)}. ${A} pour la récup, ${c} pas minute. Respire par le ventre.`],
      s,
    );
  }
  return pick(
    [`Recovery. I'm dropping it to ${T} by ${A}, ${c} a minute. Breathe in 3 steps, out 3 steps.`, `Bring it down${call(p, s)}. ${A} for the recovery, ${c} steps. Belly breathing.`],
    s,
  );
}

// ---------------------------------------------------------------- coach (run)
type RunVariants = Record<'steady' | 'rhythm_warning' | 'back_on_beat' | 'slowing_beat' | 'speeding_beat' | 'recup_end', string[]>;

export function runCoachVariants(p: Persona, targetCadence: number | null): RunVariants {
  const tc = targetCadence;
  if (p.lang === 'fr') {
    return {
      steady: [
        `Tu es pile sur le temps${call(p, 'st1')}. Garde les bras à 90 degrés, ils donnent le rythme aux jambes.`,
        `Parfait. Pose le pied sous le bassin, pas devant. Petits pas, rapides.`,
        `${wow(p, 'st3')} Regarde loin devant, menton rentré, et laisse la musique faire le reste.`,
      ],
      rhythm_warning: [
        `Tu décroches du temps${call(p, 'rw1')}. Raccourcis la foulée, accélère les pas${tc ? `, vise ${tc}` : ''}. Sinon je ralentis la musique.`,
        `Eh, tu traînes. Compte avec le kick : un, deux, un, deux. Je te laisse deux mesures.`,
      ],
      back_on_beat: [`${wow(p, 'bb1')} Re-calé sur le temps. C'est exactement ça.`, `Voilà le rythme. Tu le sens dans les appuis ? Garde-le.`],
      slowing_beat: [`OK, je baisse le tempo pour toi. Un morceau plus posé, tu reprends ton souffle.`, `Je ralentis la musique. Ce n'est pas un échec, c'est de la gestion.`],
      speeding_beat: [`Tu pousses ? Alors je monte le tempo. Morceau plus rapide, suis-le.`, `${wow(p, 'sb2')} T'as des jambes aujourd'hui, j'accélère la musique.`],
      recup_end: [`Fin de la récup. On remet du rythme, regard devant, ça repart.`, `C'est reparti${call(p, 're2')}. Relance progressive, pas de sprint tout de suite.`],
    };
  }
  return {
    steady: [
      `You're right on the beat${call(p, 'st1')}. Arms at 90 degrees, they drive the legs.`,
      `Perfect. Land under your hips, not in front. Quick light steps.`,
      `${wow(p, 'st3')} Eyes up, chin in, let the music do the work.`,
    ],
    rhythm_warning: [
      `You're falling off the beat${call(p, 'rw1')}. Shorter stride, quicker feet${tc ? `, aim for ${tc}` : ''}. Or I slow the music.`,
      `Hey, you're dragging. Count with the kick: one, two, one, two. Two bars to fix it.`,
    ],
    back_on_beat: [`${wow(p, 'bb1')} Back in the pocket. That's it.`, `There's the rhythm. Feel it in your feet? Keep it.`],
    slowing_beat: [`Alright, I'm bringing the tempo down. Easier track, get your breath back.`, `Slowing the music. That's not quitting, that's pacing.`],
    speeding_beat: [`You're pushing? Then I'm pushing the tempo. Faster track, chase it.`, `${wow(p, 'sb2')} Got legs today, speeding the music up.`],
    recup_end: [`Recovery's over. Rhythm back on, eyes forward, here we go.`, `Back to work${call(p, 're2')}. Build it up, no sprint yet.`],
  };
}

export function welcomeLine(p: Persona, goal: RunGoal | null): string {
  const g = goal ? `${goal.distanceKm} km en ${goal.targetMin} minutes` : '';
  const ge = goal ? `${goal.distanceKm} K in ${goal.targetMin} minutes` : '';
  if (p.lang === 'fr') {
    return goal
      ? `On y va${call(p, 'w')} ! Objectif ${g}. Je suis ton coach et ton DJ : chaque morceau sera calé sur la cadence qu'il te faut.`
      : `C'est parti${call(p, 'w')} ! Je suis ton coach et ton DJ : tu cours, je mixe sur tes pas.`;
  }
  return goal
    ? `Let's go${call(p, 'w')}! Goal: ${ge}. I'm your coach and your DJ, every track locked to the cadence you need.`
    : `Let's go${call(p, 'w')}! I'm your coach and your DJ: you run, I mix on your steps.`;
}

export function kmLine(p: Persona, n: number, goal: RunGoal | null): string {
  const left = goal ? Math.max(0, goal.distanceKm - n) : 0;
  const pace = goal ? goal.targetMin / goal.distanceKm : 0;
  const pm = Math.floor(pace);
  const ps = Math.round((pace - pm) * 60);
  if (p.lang === 'fr') {
    const tp = ps ? `${pm} minutes ${ps}` : `${pm} minutes`;
    if (goal && left === 0) return `${goal.distanceKm} kilomètres ! Objectif atteint${call(p, 'k')}. ${wow(p, 'kd')}`;
    return goal
      ? `Kilomètre ${n}. Encore ${left}. On reste à ${tp} au kilo, la musique tient l'allure pour toi.`
      : `Kilomètre ${n}${call(p, 'k' + n)} ! ${wow(p, 'k' + n)} Garde ce rythme.`;
  }
  const tp = ps ? `${pm}:${String(ps).padStart(2, '0')}` : `${pm} minutes`;
  if (goal && left === 0) return `${goal.distanceKm} K! Goal smashed${call(p, 'k')}. ${wow(p, 'kd')}`;
  return goal ? `Kilometre ${n}. ${left} to go. Holding ${tp} per K, the music keeps the pace for you.` : `Kilometre ${n}${call(p, 'k' + n)}! ${wow(p, 'k' + n)} Keep it rolling.`;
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

export function setStartLine(p: Persona, plan: ExercisePlan[], ex: number, set: number): string {
  const e = plan[ex];
  const n = set + 1;
  const w = workLabel(e, p.lang);
  const runIdx = plan.filter((x, i) => x.kind === 'run' && i < ex).length;
  const cue = e.kind === 'run' ? RUN_CUES[runIdx % RUN_CUES.length][p.lang === 'fr' ? 0 : 1] : cueFor(e.name, p.lang);
  const last = n === e.sets && e.sets > 1;
  const seed = `ss${ex}.${set}`;
  const tag = stationTag(plan, ex, p.lang);
  if (p.lang === 'fr') {
    const head = e.kind === 'run' && tag ? tag.trim().replace(/\.$/, '') : tag + (e.sets > 1 ? `${e.name}, série ${n} sur ${e.sets}` : e.name);
    const lastBit = last ? ` Dernière série${call(p, seed)}, tu vides le réservoir.` : '';
    return n === 1 ? `${head}. ${w ? w + '. ' : ''}${cue}${lastBit}` : `${head}${w ? ', ' + w : ''}.${lastBit || ' ' + pick(['Même qualité que la précédente.', 'Une rep après l’autre.', 'Respire en haut, souffle en poussant.'], seed)}`;
  }
  const head = e.kind === 'run' && tag ? tag.trim().replace(/\.$/, '') : tag + (e.sets > 1 ? `${e.name}, set ${n} of ${e.sets}` : e.name);
  const lastBit = last ? ` Last set${call(p, seed)}, empty the tank.` : '';
  return n === 1 ? `${head}. ${w ? w + '. ' : ''}${cue}${lastBit}` : `${head}${w ? ', ' + w : ''}.${lastBit || ' ' + pick(['Same quality as the last one.', 'One rep at a time.', 'Breathe at the top, exhale on the push.'], seed)}`;
}

/** Said at the start of a rest between two sets of the same exercise (ex/set = the upcoming one). */
export function restStartLine(p: Persona, plan: ExercisePlan[], ex: number, set: number): string {
  const e = plan[ex];
  const r = secLabel(e.restAfterSetSec, p.lang);
  const seed = `rs${ex}.${set}`;
  if (p.lang === 'fr') {
    return pick(
      [`${wow(p, seed)} Repos ${r}. Prochaine : série ${set + 1} sur ${e.sets} de ${e.name}. Bois une gorgée, respire par le nez.`, `Série validée. ${r} de repos${call(p, seed)}, et on attaque la ${set + 1} sur ${e.sets}.`],
      seed,
    );
  }
  return pick(
    [`${wow(p, seed)} Rest ${r}. Next: ${e.name}, set ${set + 1} of ${e.sets}. Sip some water, breathe through the nose.`, `Set locked in. ${r} rest${call(p, seed)}, then set ${set + 1} of ${e.sets}.`],
    seed,
  );
}

/** Said when an exercise is finished (nextEx = the next exercise). */
export function exerciseDoneLine(p: Persona, plan: ExercisePlan[], doneEx: number): string {
  const d = plan[doneEx];
  const nx = plan[doneEx + 1];
  if (!nx) return '';
  const r = secLabel(d.restAfterExerciseSec, p.lang);
  const w = workLabel(nx, p.lang);
  const seed = `ed${doneEx}`;
  if (p.lang === 'fr') {
    return `${d.name}, terminé ! ${wow(p, seed)} ${r} de pause. Ensuite : ${nx.name}${nx.sets > 1 ? `, ${nx.sets} séries${w ? ` de ${w}` : ''}` : w ? `, ${w}` : ''}. Prépare ton poste.`;
  }
  return `${d.name}, done! ${wow(p, seed)} ${r} break. Up next: ${nx.name}${nx.sets > 1 ? `, ${nx.sets} sets${w ? ` of ${w}` : ''}` : w ? `, ${w}` : ''}. Set up your station.`;
}

export function rest10Line(p: Persona, plan: ExercisePlan[], ex: number, set: number): string {
  const e = plan[ex];
  const cardio = /run|course|ski|row|sled|burpee|carry|wall/i.test(e.name);
  if (p.lang === 'fr') return `Dix secondes. ${e.name}${e.sets > 1 ? `, série ${set + 1}` : ''}. ${cardio ? 'Tu te places, ça part.' : 'Mains en place, gainage.'}`;
  return `Ten seconds. ${e.name}${e.sets > 1 ? `, set ${set + 1}` : ''}. Get in position.`;
}

export function restNudgeLine(p: Persona, plan: ExercisePlan[], ex: number, k: number): string {
  const e = plan[ex];
  const cue = cueFor(e.name, p.lang);
  const seed = `rn${ex}.${k}`;
  if (p.lang === 'fr') {
    return [
      `Visualise la prochaine série : ${lower(cue)}`,
      `Secoue les bras, garde le cœur chaud${call(p, seed)}. ${e.name} arrive.`,
      `${wow(p, seed)} Tu te lèves, tu respires fort deux fois, on y retourne.`,
    ][(k - 1) % 3];
  }
  return [`Picture the next set: ${lower(cue)}`, `Shake out your arms, keep the heart warm${call(p, seed)}. ${e.name} is coming.`, `${wow(p, seed)} Stand up, two big breaths, we go again.`][(k - 1) % 3];
}

export function sessionDoneLine(p: Persona, plan: ExercisePlan[]): string {
  const sets = plan.reduce((n, e) => n + e.sets, 0);
  const vol = plan.reduce((n, e) => n + (e.loadKg && typeof e.reps === 'number' ? e.loadKg * e.reps * e.sets : 0), 0);
  if (p.lang === 'fr') {
    return `Séance terminée${call(p, 'sd')} ! ${plan.length} exercices, ${sets} séries${vol ? `, ${Math.round(vol / 100) / 10} tonnes soulevées` : ''}. ${wow(p, 'sd')} Étire-toi, bois, mange.`;
  }
  return `Session complete${call(p, 'sd')}! ${plan.length} exercises, ${sets} sets${vol ? `, ${Math.round(vol / 100) / 10} tonnes lifted` : ''}. ${wow(p, 'sd')} Stretch, hydrate, refuel.`;
}

export function gymCountdownLine(p: Persona, plan: ExercisePlan[]): string {
  const e = plan[0];
  if (p.lang === 'fr') return `Dix secondes. On ouvre avec ${e.name}. Je gère la musique, toi tu gères la barre.`;
  return `Ten seconds. We open with ${e.name}. I run the music, you run the bar.`;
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

/** Run script, most urgent first (welcome + first tracks before the rest). */
export function runScript(coachId: string, tracks: Track[], goal: RunGoal | null, targetCadence: number | null, lang?: Lang): ScriptLine[] {
  const p = personaFor(coachId, lang);
  const ts = uniqTracks(tracks).slice(0, 30);
  const out: ScriptLine[] = [{ key: 'welcome', text: welcomeLine(p, goal), role: 'coach' }];
  ts.slice(0, 4).forEach((t) => out.push({ key: `dj@${t.id}`, text: djRunLine(p, t), role: 'artist' }));
  const v = runCoachVariants(p, targetCadence);
  for (const [id, texts] of Object.entries(v)) texts.forEach((text, i) => out.push({ key: `${id}~${i}`, text, role: 'coach' }));
  ts.slice(4).forEach((t) => out.push({ key: `dj@${t.id}`, text: djRunLine(p, t), role: 'artist' }));
  const byCad = [...ts].sort((a, b) => cad(b) - cad(a));
  byCad.slice(0, 8).forEach((t) => out.push({ key: `sprint_end@${t.id}`, text: sprintEndLine(p, t), role: 'coach' }));
  byCad.slice(-6).forEach((t) => out.push({ key: `recup_start@${t.id}`, text: recupStartLine(p, t), role: 'coach' }));
  const kms = goal ? Math.ceil(goal.distanceKm) : 5;
  for (let n = 1; n <= kms; n++) out.push({ key: `km_${n}`, text: kmLine(p, n, goal), role: 'coach' });
  return out;
}

/** Gym script for the resolved plan: every set start, rest and transition named. */
export function gymScript(coachId: string, plan: ExercisePlan[], tracks: Track[], lang?: Lang): ScriptLine[] {
  const p = personaFor(coachId, lang);
  const out: ScriptLine[] = [{ key: 'gym_countdown:0:0', text: gymCountdownLine(p, plan), role: 'coach' }];
  plan.forEach((e, ex) => {
    for (let s = 0; s < e.sets; s++) {
      out.push({ key: `gym_set_start:${ex}:${s}`, text: setStartLine(p, plan, ex, s), role: 'coach' });
      if (s + 1 < e.sets) {
        out.push({ key: `gym_rest_start:${ex}:${s + 1}`, text: restStartLine(p, plan, ex, s + 1), role: 'coach' });
        out.push({ key: `gym_rest_10s:${ex}:${s + 1}`, text: rest10Line(p, plan, ex, s + 1), role: 'coach' });
      }
    }
    // no rest after this exercise (Hyrox chains run → station): the next set start says it all
    if (ex + 1 < plan.length && e.restAfterExerciseSec > 0) {
      out.push({ key: `gym_exercise_done:${ex + 1}`, text: exerciseDoneLine(p, plan, ex), role: 'coach' });
      out.push({ key: `gym_rest_10s:${ex + 1}:0`, text: rest10Line(p, plan, ex + 1, 0), role: 'coach' });
    }
    const rests = (e.sets > 1 && e.restAfterSetSec > 0) || (ex > 0 && plan[ex - 1].restAfterExerciseSec > 0);
    if (rests) for (let k = 1; k <= 3; k++) out.push({ key: `gym_rest_nudge_${k}:${ex}`, text: restNudgeLine(p, plan, ex, k), role: 'coach' });
  });
  out.push({ key: 'gym_session_done', text: sessionDoneLine(p, plan), role: 'coach' });
  const dj = uniqTracks(tracks)
    .slice(0, 30)
    .map((t): ScriptLine => ({ key: `djg@${t.id}`, text: djGymLine(p, t), role: 'artist' }));
  // what is needed earliest first: countdown, first set, the DJ tags, then the rest in session order
  const [head, rest] = [out.slice(0, 2), out.slice(2)];
  return [...head, ...dj, ...rest].filter((l) => l.text);
}

