import { estimatedRunSeconds, RUN_PROGRAM_LIMITS, runPhases } from '../../session/runProgram';
import type { RunIntervalGroup, RunProgram } from '../../session/types';

function ProgramNumber({ label, value, min, max, step = 1, onChange }: {
  label: string;
  value: number | undefined;
  min: number;
  max: number;
  step?: number | 'any';
  onChange: (value: number) => void;
}) {
  return (
    <label className="en-interval-field">
      <span>{label}</span>
      <input
        className="gym-input"
        type="number"
        inputMode={step === 1 ? 'numeric' : 'decimal'}
        min={min}
        max={max}
        step={step}
        value={value || ''}
        placeholder="0"
        onChange={(event) => onChange(Number(event.target.value))}
      />
    </label>
  );
}

function DurationInput({ label, seconds, maxSec, onChange }: {
  label: string;
  seconds: number;
  maxSec: number;
  onChange: (seconds: number) => void;
}) {
  return (
    <ProgramNumber label={`${label} (min)`} value={Number((seconds / 60).toFixed(8))} min={0} max={maxSec / 60}
      step="any" onChange={(minutes) => onChange(minutes * 60)} />
  );
}

function PaceInput({ label, speed, onChange }: {
  label: string;
  speed: number | undefined;
  onChange: (value: number) => void;
}) {
  const pace = speed ? Math.round(3600 / speed) : 0;
  const minutes = Math.floor(pace / 60);
  const seconds = pace % 60;
  const update = (min: number, sec: number) => {
    const total = Math.max(0, Math.trunc(min)) * 60 + Math.max(0, Math.min(59, Math.trunc(sec)));
    onChange(total > 0 ? 3600 / total : 0);
  };
  return (
    <fieldset className="en-run-pace">
      <legend>{label} (min:s / km)</legend>
      <div className="en-run-step">
        <ProgramNumber label="min" value={minutes} min={0} max={600} onChange={(min) => update(min, seconds)} />
        <ProgramNumber label="s" value={seconds} min={0} max={59} onChange={(sec) => update(minutes, sec)} />
      </div>
    </fieldset>
  );
}

export function RunProgramEditor({ value, onChange }: {
  value: RunProgram;
  onChange: (program: RunProgram) => void;
}) {
  const { groups } = value;
  const limits = RUN_PROGRAM_LIMITS;
  const phases = runPhases(value);
  const estimated = phases.some((phase) => phase.unit === 'distance');
  const duration = estimatedRunSeconds(phases);
  const update = (id: number, patch: Partial<RunIntervalGroup>) => {
    onChange({ ...value, groups: groups.map((group) => group.id === id ? { ...group, ...patch } : group) });
  };

  return (
    <section className="gym-root en-interval-editor" aria-labelledby="interval-program-title">
      <div className="en-interval-heading">
        <h2 id="interval-program-title">Programme de course</h2>
        {phases.length > 0 && Number.isFinite(duration) && (
          <span>{estimated ? '≈ ' : ''}{(duration / 60).toLocaleString('fr-FR', { maximumFractionDigits: 2 })} min</span>
        )}
      </div>
      <div className="en-run-step">
        <DurationInput label="Échauffement" seconds={value.warmupSec} maxSec={limits.warmupSec}
          onChange={(warmupSec) => onChange({ ...value, warmupSec })} />
        {value.warmupSec > 0 && (
          <PaceInput label="Allure" speed={value.warmupSpeedKmh}
            onChange={(warmupSpeedKmh) => onChange({ ...value, warmupSpeedKmh })} />
        )}
      </div>
      {groups.map((group, i) => (
        <fieldset className="en-interval-group" key={group.id}>
          <legend>Bloc {i + 1}</legend>
          <div className="en-seg" role="group" aria-label={`Fin du bloc ${i + 1}`}>
            <button type="button" aria-pressed={group.effortUnit !== 'distance'}
              onClick={() => update(group.id, { effortUnit: 'time' })}>Durée</button>
            <button type="button" aria-pressed={group.effortUnit === 'distance'}
              onClick={() => update(group.id, { effortUnit: 'distance', effortKm: group.effortKm ?? 1 })}>Distance</button>
          </div>
          <div className="en-run-step">
            {group.effortUnit === 'distance' ? (
              <ProgramNumber label="Distance (km)" value={group.effortKm} min={0.01} max={limits.effortKm} step="any"
                onChange={(effortKm) => update(group.id, { effortKm })} />
            ) : (
              <DurationInput label="Course" seconds={group.effortSec} maxSec={limits.effortSec}
                onChange={(effortSec) => update(group.id, { effortSec })} />
            )}
            <PaceInput label="Allure" speed={group.effortSpeedKmh}
              onChange={(effortSpeedKmh) => update(group.id, { effortSpeedKmh })} />
            <DurationInput label="Récupération" seconds={group.recoverySec} maxSec={limits.recoverySec}
              onChange={(recoverySec) => update(group.id, { recoverySec })} />
            <ProgramNumber label="Répétitions" value={group.repeats} min={1} max={limits.repeats}
              onChange={(repeats) => update(group.id, { repeats })} />
          </div>
          {groups.length > 1 && (
            <button type="button" className="gym-btn gym-danger small" aria-label={`Supprimer le bloc ${i + 1}`}
              onClick={() => onChange({ ...value, groups: groups.filter(({ id }) => id !== group.id) })}>
              Supprimer
            </button>
          )}
        </fieldset>
      ))}
      <button type="button" className="gym-btn gym-add" disabled={groups.length >= limits.groups}
        onClick={() => {
          const id = Math.max(...groups.map((group) => group.id), 0) + 1;
          onChange({ ...value, groups: [...groups, { id, repeats: 1, effortSec: 60, effortSpeedKmh: 10, recoverySec: 0 }] });
        }}>
        + Bloc
      </button>
      <div className="en-run-step">
        <DurationInput label="Retour au calme" seconds={value.cooldownSec} maxSec={limits.cooldownSec}
          onChange={(cooldownSec) => onChange({ ...value, cooldownSec })} />
        {value.cooldownSec > 0 && (
          <PaceInput label="Allure" speed={value.cooldownSpeedKmh}
            onChange={(cooldownSpeedKmh) => onChange({ ...value, cooldownSpeedKmh })} />
        )}
      </div>
      {phases.length === 0 && <p className="en-err" role="status">Vérifie les durées, les distances, les allures et les répétitions.</p>}
    </section>
  );
}
