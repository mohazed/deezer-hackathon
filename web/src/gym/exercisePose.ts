// Exercise poses (100×100 box) and the name → pose lookup used by ExerciseIcon.

export type Pt = [number, number];
export type Limb = Pt[];
export type Kit =
  | { t: 'bar'; x1: number; x2: number; y: number; plain?: boolean }
  | { t: 'disk'; x: number; y: number; r: number }
  | { t: 'db'; x: number; y: number };
export type Pose = { head: Pt; body: Limb[]; eq?: Kit[]; soft?: Limb[] };

export const POSES: Record<string, Pose> = {
  squat: {
    head: [50, 17],
    body: [[[30, 32], [34, 42], [50, 34], [66, 42], [70, 32]], [[50, 34], [50, 58]], [[50, 58], [30, 68], [34, 88]], [[50, 58], [70, 68], [66, 88]]],
    eq: [{ t: 'bar', x1: 10, x2: 90, y: 32 }],
  },
  bench: {
    head: [22, 57],
    body: [[[30, 60], [64, 60]], [[38, 60], [38, 32]], [[64, 60], [80, 58], [84, 86]]],
    eq: [{ t: 'bar', x1: 16, x2: 60, y: 30 }],
    soft: [[[12, 71], [76, 71]], [[22, 71], [22, 88]], [[68, 71], [68, 88]]],
  },
  deadlift: {
    head: [67, 25],
    body: [[[58, 36], [34, 52]], [[34, 52], [46, 66], [42, 86], [52, 86]], [[58, 36], [66, 63]]],
    eq: [{ t: 'disk', x: 66, y: 74, r: 11 }],
  },
  pullup: {
    head: [50, 28],
    body: [[[28, 14], [22, 34], [40, 42], [60, 42], [78, 34], [72, 14]], [[50, 42], [50, 66]], [[50, 66], [44, 90]], [[50, 66], [56, 90]]],
    eq: [{ t: 'bar', x1: 10, x2: 90, y: 14, plain: true }],
  },
  pushup: {
    head: [82, 44],
    body: [[[14, 80], [70, 54]], [[70, 54], [72, 80]]],
    soft: [[[8, 87], [92, 87]]],
  },
  press: {
    head: [50, 28],
    body: [[[28, 14], [40, 40], [60, 40], [72, 14]], [[50, 40], [50, 64]], [[50, 64], [42, 88]], [[50, 64], [58, 88]]],
    eq: [{ t: 'bar', x1: 10, x2: 90, y: 14 }],
  },
  row: {
    head: [72, 30],
    body: [[[64, 38], [32, 48]], [[32, 48], [42, 66], [38, 86], [48, 86]], [[64, 38], [50, 50], [62, 58]]],
    eq: [{ t: 'disk', x: 63, y: 66, r: 9 }],
  },
  lunge: {
    head: [50, 15],
    body: [[[50, 25], [48, 52]], [[50, 30], [56, 52]], [[48, 52], [68, 58], [68, 84], [78, 84]], [[48, 52], [34, 78], [16, 84]]],
  },
  curl: {
    head: [42, 15],
    body: [[[42, 25], [42, 56]], [[42, 56], [38, 88]], [[42, 56], [50, 88]], [[42, 30], [44, 52]], [[44, 52], [64, 38]]],
    eq: [{ t: 'disk', x: 69, y: 34, r: 7 }],
  },
  plank: {
    head: [81, 53],
    body: [[[14, 80], [70, 63]], [[70, 63], [70, 80], [86, 80]]],
    soft: [[[8, 87], [92, 87]]],
  },
  dips: {
    head: [54, 18],
    body: [[[52, 30], [48, 58]], [[52, 30], [38, 42], [54, 52]], [[48, 58], [58, 74], [46, 84]]],
    soft: [[[20, 53], [84, 53]], [[28, 53], [28, 90]], [[76, 53], [76, 90]]],
  },
  lateral: {
    head: [50, 17],
    body: [[[18, 38], [50, 30], [82, 38]], [[50, 30], [50, 58]], [[50, 58], [42, 88]], [[50, 58], [58, 88]]],
    eq: [{ t: 'db', x: 14, y: 39 }, { t: 'db', x: 86, y: 39 }],
  },
  run: {
    head: [58, 16],
    body: [[[56, 27], [48, 54]], [[54, 32], [38, 44], [30, 36]], [[54, 32], [68, 42], [74, 32]], [[48, 54], [64, 66], [60, 86]], [[48, 54], [36, 70], [22, 72]]],
    soft: [[[8, 90], [92, 90]]],
  },
};

/** Keyword → pose, first match wins (names are compared without accents, lowercase). */
const RULES: [RegExp, string][] = [
  [/\brun\b|course|footing/, 'run'],
  [/traction|tirage vertical|pull.?up|chin/, 'pullup'],
  [/rowing|tirage|row/, 'row'],
  [/curl biceps|curl marteau|biceps|marteau/, 'curl'],
  [/leg curl|souleve|deadlift|hip thrust|kettlebell|swing|good morning/, 'deadlift'],
  [/fente|lunge|split/, 'lunge'],
  [/squat|presse|leg extension|mollet|cuisse/, 'squat'],
  [/militaire|overhead|epaule|arnold/, 'press'],
  [/elevation|lateral|face pull|oiseau/, 'lateral'],
  [/dips|triceps|extension/, 'dips'],
  [/pompe|push.?up|burpee/, 'pushup'],
  [/gainage|plank|crunch|abdo|planche/, 'plank'],
  [/couche|incline|developpe|ecarte|bench|pec/, 'bench'],
];

const norm = (s: string) => s.normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase();

export function poseFor(name: string): string {
  const n = norm(name);
  for (const [re, id] of RULES) if (re.test(n)) return id;
  return 'curl';
}
