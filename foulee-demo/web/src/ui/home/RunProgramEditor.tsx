// Run setup: one simple screen, no presets. Goal (time or distance) as one big number,
// a rhythm, then two switches: intervals (reps × effort + recovery) and warm-up / cool-down.
// It edits a single-block RunProgram; older multi-block programs collapse to their first block.
import '../run-setup.css';
import { estimatedRunSeconds, RUN_PROGRAM_LIMITS, runPhases } from '../../session/runProgram';
import type { RunIntervalGroup, RunProgram } from '../../session/types';

/** The four rhythms, as running paces (seconds per km). */
const RHYTHMS = [
  { id: 'easy', name: 'Tranquille', pace: 390 },
  { id: 'comfy', name: 'À l’aise', pace: 345 },
  { id: 'steady', name: 'Soutenu', pace: 300 },
  { id: 'fast', name: 'À fond', pace: 255 },
] as const;

const WARMUP_SEC = 600;
const COOLDOWN_SEC = 300;

const clamp = (v: number, lo: number, hi: number) => Math.min(hi, Math.max(lo, v));
const fmtPace = (p: number) => `${Math.floor(p / 60)}:${String(Math.round(p % 60)).padStart(2, '0')}`;
const fmtKm = (km: number) => km.toLocaleString('fr-FR', { maximumFractionDigits: 1 });
const fmtDur = (s: number) => {
  const m = Math.round(s / 60);
  return m >= 60 ? `${Math.floor(m / 60)} h ${String(m % 60).padStart(2, '0')}` : `${m} min`;
};
/** Short duration for interval efforts and recoveries: 45 s, 1 min, 1 min 30. */
const fmtShort = (s: number) => {
  if (s < 60) return `${s} s`;
  const m = Math.floor(s / 60);
  const r = s % 60;
  return r ? `${m} min ${String(r).padStart(2, '0')}` : `${m} min`;
};

function rhythmOf(kmh?: number) {
  const p = kmh ? 3600 / kmh : 345;
  return RHYTHMS.reduce((best, r) => (Math.abs(r.pace - p) < Math.abs(best.pace - p) ? r : best));
}

/** Big − value + control. */
function Big({ label, value, unit, onDec, onInc, decDisabled, incDisabled }: {
  label: string;
  value: string;
  unit: string;
  onDec: () => void;
  onInc: () => void;
  decDisabled?: boolean;
  incDisabled?: boolean;
}) {
  return (
    <div className="rs-big" role="group" aria-label={label}>
      <button type="button" aria-label={`${label} : moins`} onClick={onDec} disabled={decDisabled}>−</button>
      <output className="tnum" aria-live="polite">
        <b>{value}</b>
        <span>{unit}</span>
      </output>
      <button type="button" aria-label={`${label} : plus`} onClick={onInc} disabled={incDisabled}>+</button>
    </div>
  );
}

/** Small − value + inline control for interval rows. */
function Small({ label, value, onDec, onInc, decDisabled, incDisabled }: {
  label: string;
  value: string;
  onDec: () => void;
  onInc: () => void;
  decDisabled?: boolean;
  incDisabled?: boolean;
}) {
  return (
    <div className="rs-sm" role="group" aria-label={label}>
      <span className="rs-sm-l">{label}</span>
      <span className="rs-stp">
        <button type="button" aria-label={`${label} : moins`} onClick={onDec} disabled={decDisabled}>−</button>
        <output className="tnum" aria-live="polite">{value}</output>
        <button type="button" aria-label={`${label} : plus`} onClick={onInc} disabled={incDisabled}>+</button>
      </span>
    </div>
  );
}

function Switch({ label, sub, on, onChange }: { label: string; sub: string; on: boolean; onChange: (on: boolean) => void }) {
  return (
    <button type="button" role="switch" aria-checked={on} className="rs-sw" onClick={() => onChange(!on)}>
      <span className="rs-sw-t">
        <b>{label}</b>
        <small>{sub}</small>
      </span>
      <i aria-hidden="true" />
    </button>
  );
}

const timeStep = (s: number, up: boolean) => {
  const ref = up ? s : s - 1;
  return ref < 1200 ? 60 : ref < 3600 ? 300 : 600;
};
const kmStep = (km: number, up: boolean) => ((up ? km : km - 0.01) < 5 ? 0.5 : 1);
const shortStep = (s: number, up: boolean) => ((up ? s : s - 1) < 60 ? 15 : 30);

export function RunProgramEditor({ value, onChange }: { value: RunProgram; onChange: (program: RunProgram) => void }) {
  const L = RUN_PROGRAM_LIMITS;
  const gr: RunIntervalGroup = value.groups[0] ?? { id: 1, repeats: 1, effortSec: 1800, effortSpeedKmh: 3600 / 345, recoverySec: 0 };
  const dist = gr.effortUnit === 'distance';
  const intervals = gr.repeats > 1;
  const ends = value.warmupSec > 0 || value.cooldownSec > 0;
  const rhythm = rhythmOf(gr.effortSpeedKmh);

  const set = (patch: Partial<RunIntervalGroup>, top: Partial<RunProgram> = {}) =>
    onChange({ ...value, ...top, groups: [{ ...gr, ...patch }] });

  const phases = runPhases(value);
  const total = estimatedRunSeconds(phases);
  const km = phases.reduce((s, ph) => s + (ph.unit === 'distance' ? ph.amount : ((ph.speedKmh ?? 0) * ph.amount) / 3600), 0);

  // Goal: whole run when steady; one effort when doing intervals.
  const km0 = gr.effortKm ?? (intervals ? 0.4 : 5);
  const goal = dist
    ? intervals
      ? { value: km0 < 1 ? String(Math.round(km0 * 1000)) : fmtKm(km0), unit: km0 < 1 ? 'm' : 'km' }
      : { value: fmtKm(km0), unit: 'km' }
    : intervals
      ? gr.effortSec < 60
        ? { value: String(gr.effortSec), unit: 's' }
        : { value: gr.effortSec % 60 ? `${Math.floor(gr.effortSec / 60)}:${String(gr.effortSec % 60).padStart(2, '0')}` : String(gr.effortSec / 60), unit: 'min' }
      : { value: String(Math.round(gr.effortSec / 60)), unit: 'min' };

  const decGoal = () => {
    if (dist) {
      const step = intervals ? (km0 <= 1 ? 0.1 : 0.5) : kmStep(km0, false);
      set({ effortKm: clamp(Math.round((km0 - step) * 10) / 10, intervals ? 0.1 : 0.5, L.effortKm) });
    } else {
      const step = intervals ? shortStep(gr.effortSec, false) : timeStep(gr.effortSec, false);
      set({ effortSec: clamp(gr.effortSec - step, intervals ? 15 : 300, L.effortSec) });
    }
  };
  const incGoal = () => {
    if (dist) {
      const step = intervals ? (km0 < 1 ? 0.1 : 0.5) : kmStep(km0, true);
      set({ effortKm: clamp(Math.round((km0 + step) * 10) / 10, 0.1, L.effortKm) });
    } else {
      const step = intervals ? shortStep(gr.effortSec, true) : timeStep(gr.effortSec, true);
      set({ effortSec: clamp(gr.effortSec + step, 15, L.effortSec) });
    }
  };
  const goalMin = dist ? km0 <= (intervals ? 0.1 : 0.5) : gr.effortSec <= (intervals ? 15 : 300);

  const setUnit = (d: boolean) => {
    if (d === dist) return;
    if (d) set({ effortUnit: 'distance', effortKm: intervals ? 0.4 : 5 });
    else set({ effortUnit: 'time', effortSec: intervals ? 60 : 1800 });
  };
  const setIntervals = (on: boolean) => {
    if (on) set(dist ? { repeats: 8, effortKm: 0.4, recoverySec: 60 } : { repeats: 8, effortSec: 60, recoverySec: 60 });
    else set(dist ? { repeats: 1, effortKm: 5, recoverySec: 0 } : { repeats: 1, effortSec: 1800, recoverySec: 0 });
  };

  return (
    <section className="rs" aria-label="Ta course">
      <div className="rs-goal">
        <div className="rs-unit" role="radiogroup" aria-label="Objectif">
          <button type="button" role="radio" aria-checked={!dist} onClick={() => setUnit(false)}>Temps</button>
          <button type="button" role="radio" aria-checked={dist} onClick={() => setUnit(true)}>Distance</button>
        </div>
        <Big label={intervals ? 'Chaque effort' : 'Objectif'} value={goal.value} unit={goal.unit} onDec={decGoal} onInc={incGoal} decDisabled={goalMin} />
        <p className="rs-sum tnum">
          {phases.length ? `≈ ${fmtDur(total)} · ≈ ${fmtKm(Math.round(km * 10) / 10)} km au total` : ' '}
        </p>
      </div>

      <h2 className="rs-h">Rythme</h2>
      <div className="rs-rhythm" role="radiogroup" aria-label="Rythme">
        {RHYTHMS.map((r, i) => (
          <button key={r.id} type="button" role="radio" aria-checked={rhythm.id === r.id} onClick={() => set({ effortSpeedKmh: 3600 / r.pace })}>
            <span className="rs-bars" aria-hidden="true">
              {RHYTHMS.map((_, j) => <i key={j} className={j <= i ? 'on' : ''} />)}
            </span>
            <b>{r.name}</b>
            <small className="tnum">{fmtPace(r.pace)} /km</small>
          </button>
        ))}
      </div>

      <div className="rs-opts">
        <Switch label="Fractionné" sub={intervals ? `${gr.repeats} × ${dist ? (km0 < 1 ? `${Math.round(km0 * 1000)} m` : `${fmtKm(km0)} km`) : fmtShort(gr.effortSec)}, récup ${fmtShort(gr.recoverySec)}` : 'Alterner efforts et récup'} on={intervals} onChange={setIntervals} />
        {intervals && (
          <div className="rs-more">
            <Small label="Répétitions" value={`× ${gr.repeats}`}
              onDec={() => set({ repeats: clamp(gr.repeats - 1, 2, L.repeats) })}
              onInc={() => set({ repeats: clamp(gr.repeats + 1, 2, L.repeats) })}
              decDisabled={gr.repeats <= 2} incDisabled={gr.repeats >= L.repeats} />
            <Small label="Récup" value={fmtShort(gr.recoverySec)}
              onDec={() => set({ recoverySec: clamp(gr.recoverySec - shortStep(gr.recoverySec, false), 15, L.recoverySec) })}
              onInc={() => set({ recoverySec: clamp(gr.recoverySec + shortStep(gr.recoverySec, true), 15, L.recoverySec) })}
              decDisabled={gr.recoverySec <= 15} incDisabled={gr.recoverySec >= L.recoverySec} />
          </div>
        )}
        <Switch label="Échauffement et retour au calme" sub={`${WARMUP_SEC / 60} min avant, ${COOLDOWN_SEC / 60} min après`} on={ends}
          onChange={(on) => onChange({ ...value, warmupSec: on ? WARMUP_SEC : 0, cooldownSec: on ? COOLDOWN_SEC : 0 })} />
      </div>
      {phases.length === 0 && <p className="en-err" role="status">Choisis une durée ou une distance.</p>}
    </section>
  );
}
