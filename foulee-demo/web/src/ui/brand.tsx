// Cadence brand. Mark "Piste": three lanes of an athletics bend form a C, with a runner (white dot)
// coming out of the turn. Lanes: Deezer purple #A238FF / lane red #FF3D6E / purple, on #0F0D13.
// Animated, it beats like the Deezer logo: the lanes thicken one after another, the runner squashes.
// Wordmark: "cadence", Space Grotesk Bold, lowercase.

export const BRAND = 'Cadence';
export const TAGLINE = 'Ta musique suit ta foulée.';
export const BASELINE = 'Le DJ qui court à ton rythme';

const P = '#A238FF';
const R = '#FF3D6E';
const W = '#FFFFFF';
const INK = '#0F0D13';
/** Cadence colour set, one per sequencer column on decorative strips. */
const STRIP = ['#A238FF', '#FF3D6E', '#3D8BFF', '#2EE6A6', '#FF8A3D', '#FFD23F'];

// C-shaped arcs (radius 40 / 28 / 16, opening ±50° on the right) in a 100×100 box, and the runner.
const LANES = [
  'M75.71 19.36 A40 40 0 1 0 75.71 80.64',
  'M68 28.55 A28 28 0 1 0 68 71.45',
  'M60.28 37.74 A16 16 0 1 0 60.28 62.26',
];
const RUNNER = { cx: 60.28, cy: 37.74 };

/**
 * The Piste mark. `tile`: in a rounded dark tile (app icon). `animated`: beats at ~170 steps/min.
 * `on`: lane colour. On a coloured field (`on` not purple) the middle lane turns ink and the runner red.
 * (`off` / `head` are kept for callers of the old step-grid mark: `head` colours the middle lane there.)
 */
export function CadenceMark({
  size = 32,
  animated = false,
  tile = true,
  on = P,
  head,
}: {
  size?: number;
  animated?: boolean;
  tile?: boolean;
  on?: string;
  off?: string;
  head?: string;
}) {
  const onColour = on.toUpperCase() !== P;
  const mid = onColour ? head ?? INK : R;
  const runner = onColour ? R : W;
  return (
    <svg
      className={`cad-mark${animated ? ' cad-anim' : ''}`}
      width={size}
      height={size}
      viewBox={tile ? '-14 -14 128 128' : '0 0 100 100'}
      role="img"
      aria-label={BRAND}
    >
      {tile && <rect x={-14} y={-14} width={128} height={128} rx={30} fill={INK} />}
      <g fill="none" strokeWidth={8} strokeLinecap="round">
        <path className="cad-lane cad-l1" d={LANES[0]} stroke={on} />
        <path className="cad-lane cad-l2" d={LANES[1]} stroke={mid} />
        <path className="cad-lane cad-l3" d={LANES[2]} stroke={on} />
      </g>
      <circle
        className="cad-runner"
        cx={RUNNER.cx}
        cy={RUNNER.cy}
        r={7.5}
        fill={runner}
        {...(onColour ? { stroke: INK, strokeWidth: 3 } : {})}
      />
    </svg>
  );
}

/** Mark + "cadence" wordmark. */
export function CadenceLogo({ size = 28, className = '' }: { size?: number; className?: string }) {
  return (
    <span className={`cad-logo ${className}`} style={{ fontSize: size * 0.9 }}>
      <CadenceMark size={size} />
      <span className="cad-word">cadence</span>
    </span>
  );
}

/** Decorative sequencer strip (pitch slide): columns of steps, one white playhead column. */
export function SequencerStrip({ cols = 10, rows = 5, head = 4, className = '' }: { cols?: number; rows?: number; head?: number; className?: string }) {
  const cell = 16;
  // deterministic "pattern": a kick/snare-like spread of lit steps
  const lit = (r: number, c: number) => (c * 7 + r * 3) % 5 === 0 || (r === rows - 1 && c % 3 === 0) || (r === 0 && c % 4 === 1);
  return (
    <svg className={`cad-seq ${className}`} width={cols * cell} height={rows * cell} viewBox={`0 0 ${cols * cell} ${rows * cell}`} aria-hidden="true">
      {Array.from({ length: rows }, (_, r) =>
        Array.from({ length: cols }, (_, c) => (
          <circle
            key={`${r}-${c}`}
            cx={c * cell + cell / 2}
            cy={r * cell + cell / 2}
            r={cell * 0.3}
            fill={c === head ? W : lit(r, c) ? STRIP[c % STRIP.length] : '#2A2535'}
            style={{ animationDelay: `${c * 0.12}s` }}
            className={c === head ? 'cad-head' : undefined}
          />
        )),
      )}
    </svg>
  );
}
