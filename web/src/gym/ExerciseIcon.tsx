// Exercise pictograms, "Couloirs" style: each limb is drawn as the three lanes of the Piste mark
// (purple / pink / purple), the head is the white runner. One pose per movement family in a 100×100 box.

import { POSES, poseFor, type Kit, type Limb } from './exercisePose';

const P = '#A238FF';
const R = '#FF3D6E';
const INK = '#0F0D13';
const MU = '#A69EB6';
const L2 = '#4A4258';

const d = (pts: Limb) => 'M' + pts.map((q) => q.join(' ')).join(' L');

function Kit({ e }: { e: Kit }) {
  const s = 4.5;
  if (e.t === 'bar') {
    const h = 18;
    const wd = 6.5;
    return (
      <>
        <line x1={e.x1} y1={e.y} x2={e.x2} y2={e.y} stroke={MU} strokeWidth={s} strokeLinecap="round" />
        {!e.plain && (
          <>
            <rect x={e.x1 + 3} y={e.y - h / 2} width={wd} height={h} rx={2} fill={MU} />
            <rect x={e.x2 - 3 - wd} y={e.y - h / 2} width={wd} height={h} rx={2} fill={MU} />
          </>
        )}
      </>
    );
  }
  if (e.t === 'disk')
    return (
      <>
        <circle cx={e.x} cy={e.y} r={e.r} fill="none" stroke={MU} strokeWidth={s} />
        <circle cx={e.x} cy={e.y} r={2.4} fill={MU} />
      </>
    );
  return (
    <>
      <line x1={e.x} y1={e.y - 8} x2={e.x} y2={e.y + 8} stroke={MU} strokeWidth={s} strokeLinecap="round" />
      <rect x={e.x - 6} y={e.y - 11} width={12} height={5} rx={1.5} fill={MU} />
      <rect x={e.x - 6} y={e.y + 6} width={12} height={5} rx={1.5} fill={MU} />
    </>
  );
}

/** The exercise's pictogram. `tile` draws the dark rounded square behind it (off when the parent paints one). */
export function ExerciseIcon({ name, size = 48, tile = true, className }: { name: string; size?: number; tile?: boolean; className?: string }) {
  const x = POSES[poseFor(name)];
  const lanes = (c: string, w: number) =>
    x.body.map((b, i) => <path key={i} d={d(b)} fill="none" stroke={c} strokeWidth={w} strokeLinecap="round" strokeLinejoin="round" />);
  return (
    <svg className={className} width={size} height={size} viewBox="0 0 100 100" aria-hidden="true" focusable="false">
      {tile && (
        <>
          <rect width="100" height="100" rx="14" fill={INK} />
          <rect x="1" y="1" width="98" height="98" rx="13" fill="none" stroke="#2A2535" strokeWidth="2" />
        </>
      )}
      <g transform="translate(10 10) scale(0.8)">
        {(x.soft ?? []).map((s, i) => (
          <path key={`s${i}`} d={d(s)} fill="none" stroke={L2} strokeWidth={4.5} strokeLinecap="round" strokeLinejoin="round" />
        ))}
        {(x.eq ?? []).map((e, i) => (
          <Kit key={`e${i}`} e={e} />
        ))}
        {lanes(P, 21)}
        {lanes(INK, 12.5)}
        {lanes(R, 5.5)}
        <circle cx={x.head[0]} cy={x.head[1]} r={9} fill="#fff" stroke={INK} strokeWidth={3} />
      </g>
    </svg>
  );
}
