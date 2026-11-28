import type { GymProgram } from '../session/types';
import './gym.css';

function fmtRest(sec: number): string {
  const m = Math.floor(sec / 60);
  const s = sec % 60;
  if (m === 0) return `${s} s`;
  return s === 0 ? `${m} min` : `${m} min ${String(s).padStart(2, '0')}`;
}

interface StepperProps {
  label: string;
  value: number;
  min: number;
  max: number;
  step: number;
  format?: (v: number) => string;
  onChange(v: number): void;
}

function Stepper({ label, value, min, max, step, format, onChange }: StepperProps) {
  const set = (v: number) => onChange(Math.min(max, Math.max(min, v)));
  return (
    <div className="gym-stepper">
      <div className="gym-stepper-label">{label}</div>
      <div className="gym-stepper-row">
        <button type="button" className="gym-step-btn" aria-label={`${label} moins`} disabled={value <= min} onClick={() => set(value - step)}>
          −
        </button>
        <div className="gym-stepper-value">{format ? format(value) : value}</div>
        <button type="button" className="gym-step-btn" aria-label={`${label} plus`} disabled={value >= max} onClick={() => set(value + step)}>
          +
        </button>
      </div>
    </div>
  );
}

export function GymSetup(props: { value: GymProgram; onChange(p: GymProgram): void }) {
  const p = props.value;
  const up = (patch: Partial<GymProgram>) => props.onChange({ ...p, ...patch });
  const hyrox = p.style === 'hyrox';
  return (
    <div className="gym-root gym-setup">
      <div className="gym-seg" role="radiogroup" aria-label="Style">
        {(['muscu', 'hyrox'] as const).map((s) => (
          <button
            key={s}
            type="button"
            role="radio"
            aria-checked={p.style === s}
            className={`gym-seg-btn${p.style === s ? ' on' : ''}`}
            onClick={() => up({ style: s })}
          >
            {s === 'muscu' ? 'Muscu' : 'Hyrox'}
          </button>
        ))}
      </div>
      <Stepper label={hyrox ? 'Stations' : 'Exercices'} value={p.exercises} min={1} max={12} step={1} onChange={(v) => up({ exercises: v })} />
      <Stepper
        label={hyrox ? 'Rounds par station' : 'Séries par exercice'}
        value={p.setsPerExercise}
        min={1}
        max={10}
        step={1}
        onChange={(v) => up({ setsPerExercise: v })}
      />
      <Stepper
        label={hyrox ? 'Repos entre rounds' : 'Repos entre séries'}
        value={p.restBetweenSetsSec}
        min={15}
        max={300}
        step={15}
        format={fmtRest}
        onChange={(v) => up({ restBetweenSetsSec: v })}
      />
      <Stepper
        label={hyrox ? 'Repos entre stations' : 'Repos entre exercices'}
        value={p.restBetweenExercisesSec}
        min={180}
        max={420}
        step={30}
        format={fmtRest}
        onChange={(v) => up({ restBetweenExercisesSec: v })}
      />
    </div>
  );
}
