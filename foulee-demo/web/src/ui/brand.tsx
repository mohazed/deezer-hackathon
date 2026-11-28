// Cadence brand (DA "Piste 05 · Séquenceur"): a 5×5 drum-machine step grid that draws a C,
// with the playhead in white. Palette: #A238FF (Deezer purple), #0F0D13, #2A2535, #FFFFFF.
// Wordmark: "cadence", Space Grotesk Bold, lowercase.

export const BRAND = 'Cadence';
export const TAGLINE = 'Ta musique suit ta foulée.';
export const BASELINE = 'Le DJ qui court à ton rythme';

const P = '#A238FF';
const W = '#FFFFFF';
// 5×5 step grid, row by row: P = lit step, W = playhead, . = off
const GRID = ['.PPP.', 'P....', 'P....', 'P....', '.PPW.'];
/** Cadence colour set, one per sequencer column on decorative strips (the logo itself stays violet). */
const STRIP = ['#A238FF', '#FF4FA3', '#3D8BFF', '#2EE6A6', '#FF8A3D', '#FFD23F'];

/** App icon: the step grid in a rounded dark tile. `animated`: the playhead walks the C. */
export function CadenceMark({
  size = 32,
  animated = false,
  tile = true,
  on = P,
  off = '#2A2535',
  head = W,
}: {
  size?: number;
  animated?: boolean;
  tile?: boolean;
  /** cell colours, for the mark on a coloured field (e.g. white steps on Deezer purple) */
  on?: string;
  off?: string;
  head?: string;
}) {
  const cell = 20;
  const pad = 14;
  const box = pad * 2 + cell * 5;
  return (
    <svg
      className={`cad-mark${animated ? ' cad-anim' : ''}`}
      width={size}
      height={size}
      viewBox={`0 0 ${box} ${box}`}
      role="img"
      aria-label={BRAND}
    >
      {tile && <rect width={box} height={box} rx={box * 0.24} fill="#0F0D13" />}
      {GRID.flatMap((row, r) =>
        [...row].map((c, k) => (
          <circle
            key={`${r}-${k}`}
            cx={pad + k * cell + cell / 2}
            cy={pad + r * cell + cell / 2}
            r={cell * 0.36}
            fill={c === 'P' ? on : c === 'W' ? head : off}
            className={c === 'W' ? 'cad-head' : c === 'P' ? 'cad-on' : undefined}
          />
        )),
      )}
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
