// Run programme as a sequencer track (DA Cadence): ready-made sessions on top, the session drawn as a row of
// steps (width = time, height = pace), tap a step to tune it with big − / + controls. No typing needed.
import { useState } from 'react';
import { estimatedRunSeconds, RUN_PROGRAM_LIMITS, runPhases } from '../../session/runProgram';
import type { RunIntervalGroup, RunProgram } from '../../session/types';

type Sel = 'warmup' | 'cooldown' | number; // number = group id

/** km/h for a pace in seconds per km (presets are written in runner paces: 300 = 5:00 /km). */
const kmh = (secPerKm: number) => 3600 / secPerKm;
const g = (id: number, p: Partial<RunIntervalGroup>): RunIntervalGroup => ({ id, repeats: 1, effortSec: 600, effortSpeedKmh: 10, recoverySec: 0, ...p });

interface Preset {
  id: string;
  name: string;
  sub: string;
  /** big typographic mark on the card */
  tag: string;
  /** card colours (gradient from → to) */
  from: string;
  to: string;
  program: RunProgram;
}

export const RUN_PRESETS: Preset[] = [
  { id: 'footing', tag: '30′', from: '#3D8BFF', to: '#2EE6A6', name: 'Footing', sub: '30 min tranquille', program: { warmupSec: 0, warmupSpeedKmh: kmh(400), cooldownSec: 0, cooldownSpeedKmh: kmh(420), groups: [g(1, { effortSec: 1800, effortSpeedKmh: kmh(360) })] } },
  { id: 'fractionne', tag: '10×1′', from: '#FF4FA3', to: '#FF8A3D', name: 'Fractionné', sub: '10 × 1 min vite', program: { warmupSec: 600, warmupSpeedKmh: kmh(400), cooldownSec: 300, cooldownSpeedKmh: kmh(420), groups: [g(1, { repeats: 10, effortSec: 60, effortSpeedKmh: kmh(255), recoverySec: 60 })] } },
  { id: 'pyramide', tag: '1-2-3', from: '#FF8A3D', to: '#FFD23F', name: 'Pyramide', sub: '1-2-3-2-1 min', program: { warmupSec: 600, warmupSpeedKmh: kmh(400), cooldownSec: 300, cooldownSpeedKmh: kmh(420), groups: [
    g(1, { effortSec: 60, effortSpeedKmh: kmh(255), recoverySec: 60 }), g(2, { effortSec: 120, effortSpeedKmh: kmh(265), recoverySec: 60 }), g(3, { effortSec: 180, effortSpeedKmh: kmh(275), recoverySec: 90 }),
    g(4, { effortSec: 120, effortSpeedKmh: kmh(265), recoverySec: 60 }), g(5, { effortSec: 60, effortSpeedKmh: kmh(255), recoverySec: 0 }),
  ] } },
  { id: '10k', tag: '10K', from: '#A238FF', to: '#FF4FA3', name: '10 km', sub: 'objectif 50 min', program: { warmupSec: 0, warmupSpeedKmh: kmh(400), cooldownSec: 0, cooldownSpeedKmh: kmh(420), groups: [g(1, { effortUnit: 'distance', effortKm: 10, effortSec: 3000, effortSpeedKmh: kmh(300) })] } },
  { id: 'seuil', tag: '3×8′', from: '#2EE6A6', to: '#3D8BFF', name: 'Seuil', sub: '3 × 8 min soutenu', program: { warmupSec: 900, warmupSpeedKmh: kmh(400), cooldownSec: 600, cooldownSpeedKmh: kmh(420), groups: [g(1, { repeats: 3, effortSec: 480, effortSpeedKmh: kmh(290), recoverySec: 120 })] } },
  { id: 'longue', tag: '1h15', from: '#FFD23F', to: '#2EE6A6', name: 'Sortie longue', sub: '1 h 15 en endurance', program: { warmupSec: 0, warmupSpeedKmh: kmh(400), cooldownSec: 0, cooldownSpeedKmh: kmh(420), groups: [g(1, { effortSec: 4500, effortSpeedKmh: kmh(380) })] } },
];

// ------------------------------------------------------------------ formatting
const fmtDur = (s: number) => {
  const m = Math.floor(s / 60);
  const r = Math.round(s % 60);
  if (s >= 3600) return `${Math.floor(m / 60)} h ${String(m % 60).padStart(2, '0')}`;
  return r ? `${m}:${String(r).padStart(2, '0')}` : `${m} min`;
};
const fmtShort = (s: number) => (s % 60 === 0 ? `${s / 60}′` : `${Math.floor(s / 60)}′${String(s % 60).padStart(2, '0')}`);
const paceSec = (kmh?: number) => (kmh ? Math.round(3600 / kmh) : 0);
const fmtPace = (kmh?: number) => {
  const p = paceSec(kmh);
  return p ? `${Math.floor(p / 60)}:${String(p % 60).padStart(2, '0')}` : '—';
};
const fmtKm = (km: number) => `${km.toLocaleString('fr-FR', { maximumFractionDigits: 2 })} km`;
const clamp = (v: number, lo: number, hi: number) => Math.min(hi, Math.max(lo, v));
/** Mix two #rrggbb colours (t = 0 → a, 1 → b). */
const mix = (a: string, b: string, t: number) => {
  const c = (h: string, i: number) => parseInt(h.slice(1 + i * 2, 3 + i * 2), 16);
  return `rgb(${[0, 1, 2].map((i) => Math.round(c(a, i) + (c(b, i) - c(a, i)) * t)).join(',')})`;
};
const snap = (v: number, step: number) => Math.round(v / step) * step;

function groupSummary(gr: RunIntervalGroup): string {
  const work = gr.effortUnit === 'distance' ? fmtKm(gr.effortKm ?? 0) : fmtShort(gr.effortSec);
  const reps = gr.repeats > 1 ? `${gr.repeats} × ` : '';
  const rec = gr.recoverySec > 0 ? ` · récup ${fmtShort(gr.recoverySec)}` : '';
  return `${reps}${work} à ${fmtPace(gr.effortSpeedKmh)}${rec}`;
}

// ------------------------------------------------------------------ pieces
/** Big − value + control. */
function Stepper({ label, value, onDec, onInc, decDisabled, incDisabled }: {
  label: string;
  value: string;
  onDec: () => void;
  onInc: () => void;
  decDisabled?: boolean;
  incDisabled?: boolean;
}) {
  return (
    <div className="rp-step" role="group" aria-label={label}>
      <span className="rp-step-l">{label}</span>
      <div className="rp-step-c">
        <button type="button" aria-label={`${label} : moins`} onClick={onDec} disabled={decDisabled}>−</button>
        <output className="rp-step-v tnum" aria-live="polite">{value}</output>
        <button type="button" aria-label={`${label} : plus`} onClick={onInc} disabled={incDisabled}>+</button>
      </div>
    </div>
  );
}

const durStep = (s: number) => (s < 120 ? 15 : s < 600 ? 30 : s < 1800 ? 60 : 300);
function DurationStepper({ label, sec, min, max, onChange }: { label: string; sec: number; min: number; max: number; onChange: (s: number) => void }) {
  return (
    <Stepper
      label={label}
      value={sec > 0 ? fmtDur(sec) : 'aucun'}
      onDec={() => onChange(clamp(snap(sec - durStep(sec - 1), 15), min, max))}
      onInc={() => onChange(clamp(snap(sec + durStep(sec), 15), min, max))}
      decDisabled={sec <= min}
      incDisabled={sec >= max}
    />
  );
}
function PaceStepper({ kmh, onChange }: { kmh?: number; onChange: (kmh: number) => void }) {
  const p = paceSec(kmh) || 360;
  const set = (s: number) => onChange(3600 / clamp(s, 103, 900));
  return (
    <Stepper label="Allure (min/km)" value={fmtPace(3600 / p)} onDec={() => set(p - 5)} onInc={() => set(p + 5)} decDisabled={p <= 103} incDisabled={p >= 900} />
  );
}

/** Same session (ignores ids and key order; warm-up / cool-down pace only counts when they are on). */
function sameProgram(a: RunProgram, b: RunProgram): boolean {
  const gk = (x: RunIntervalGroup) =>
    [x.repeats, x.effortUnit === 'distance' ? `d${x.effortKm}` : `t${x.effortSec}`, Math.round(x.effortSpeedKmh ?? 0), x.recoverySec].join('|');
  const k = (p: RunProgram) =>
    [p.warmupSec, p.warmupSec ? p.warmupSpeedKmh : 0, p.cooldownSec, p.cooldownSec ? p.cooldownSpeedKmh : 0, ...p.groups.map(gk)].join(';');
  return k(a) === k(b);
}

// ------------------------------------------------------------------ editor
export function RunProgramEditor({ value, onChange }: { value: RunProgram; onChange: (program: RunProgram) => void }) {
  const limits = RUN_PROGRAM_LIMITS;
  const { groups } = value;
  const phases = runPhases(value);
  const total = estimatedRunSeconds(phases);
  const km = phases.reduce((s, ph) => s + (ph.unit === 'distance' ? ph.amount : ((ph.speedKmh ?? 0) * ph.amount) / 3600), 0);
  const estimated = phases.some((ph) => ph.unit === 'distance');
  const [sel, setSel] = useState<Sel>(groups[0]?.id ?? 'warmup');
  const preset = RUN_PRESETS.find((p) => sameProgram(p.program, value))?.id ?? null;
  const update = (id: number, patch: Partial<RunIntervalGroup>) =>
    onChange({ ...value, groups: groups.map((gr) => (gr.id === id ? { ...gr, ...patch } : gr)) });
  const selGroup = typeof sel === 'number' ? groups.find((gr) => gr.id === sel) : undefined;
  const selIndex = selGroup ? groups.indexOf(selGroup) : -1;
  const isSel = (s: Sel) => sel === s || (typeof s === 'number' && !selGroup && s === groups[0]?.id);

  const addGroup = () => {
    const id = Math.max(...groups.map((gr) => gr.id), 0) + 1;
    const last = groups[groups.length - 1];
    onChange({ ...value, groups: [...groups, g(id, { effortSec: last?.effortSec ?? 300, effortSpeedKmh: last?.effortSpeedKmh ?? 11, recoverySec: last?.recoverySec || 60 })] });
    setSel(id);
  };

  return (
    <section className="rp" aria-labelledby="rp-title">
      <h2 id="rp-title" className="rp-h">Ta course</h2>

      <div className="rp-presets" role="radiogroup" aria-label="Séances prêtes">
        {RUN_PRESETS.map((p) => (
          <button
            key={p.id}
            type="button"
            role="radio"
            aria-checked={preset === p.id}
            className="rp-preset"
            style={{ background: `linear-gradient(140deg, ${p.from}, ${p.to})` }}
            onClick={() => {
              onChange(structuredClone(p.program));
              setSel(p.program.groups[0].id);
            }}
          >
            <em className="tnum">{p.tag}</em>
            <b>{p.name}</b>
            <span>{p.sub}</span>
          </button>
        ))}
      </div>

      {/* the session as a sequencer track */}
      <div className="rp-track-card">
        <div className="rp-total tnum">
          <b>{phases.length ? `${estimated ? '≈ ' : ''}${fmtDur(Math.round(total))}` : '—'}</b>
          <span>{km > 0 ? `≈ ${fmtKm(Math.round(km * 10) / 10)}` : ''}</span>
        </div>
        <div className="rp-track" role="listbox" aria-label="Étapes de la séance">
          {phases.map((ph, i) => {
            const sec = ph.unit === 'time' ? ph.amount : (3600 * ph.amount) / (ph.speedKmh || 10);
            const owner: Sel = ph.kind === 'warmup' ? 'warmup' : ph.kind === 'cooldown' ? 'cooldown' : groups[(ph.round?.group ?? 1) - 1].id;
            const h = ph.kind === 'recovery' ? 18 : clamp(((ph.speedKmh ?? 8) - 6) / 10, 0.22, 1) * 100;
            const hot = clamp(((ph.speedKmh ?? 10) - 10) / 5, 0, 1); // 6:00 /km → violet, 4:00 /km → pink
            const color = ph.kind === 'effort' ? mix('#A238FF', '#FF4FA3', hot) : ph.kind === 'recovery' ? '#2EE6A6' : '#3D8BFF';
            return (
              <button
                key={i}
                type="button"
                role="option"
                aria-selected={isSel(owner)}
                aria-label={`${ph.kind === 'effort' ? 'Course' : ph.kind === 'recovery' ? 'Récupération' : ph.kind === 'warmup' ? 'Échauffement' : 'Retour au calme'} ${fmtDur(Math.round(sec))}`}
                className={`rp-pad k-${ph.kind}${isSel(owner) ? ' on' : ''}`}
                style={{ flexGrow: Math.max(sec, 20), ['--pad' as string]: color }}
                onClick={() => setSel(owner)}
              >
                <i style={{ height: `${h}%` }} />
              </button>
            );
          })}
        </div>
        <div className="rp-legend">
          <button type="button" className={`rp-chip${value.warmupSec > 0 ? ' set' : ''}${sel === 'warmup' ? ' on' : ''}`} onClick={() => {
            if (value.warmupSec === 0) onChange({ ...value, warmupSec: 600 });
            setSel('warmup');
          }}>
            {value.warmupSec > 0 ? `Échauffement ${fmtShort(value.warmupSec)}` : '+ Échauffement'}
          </button>
          {groups.map((gr, i) => (
            <button key={gr.id} type="button" className={`rp-chip set k-effort${isSel(gr.id) ? ' on' : ''}`} onClick={() => setSel(gr.id)}>
              {groups.length > 1 ? `Bloc ${i + 1}` : 'Course'}
            </button>
          ))}
          {groups.length < limits.groups && (
            <button type="button" className="rp-chip" onClick={addGroup}>+ Bloc</button>
          )}
          <button type="button" className={`rp-chip${value.cooldownSec > 0 ? ' set' : ''}${sel === 'cooldown' ? ' on' : ''}`} onClick={() => {
            if (value.cooldownSec === 0) onChange({ ...value, cooldownSec: 300 });
            setSel('cooldown');
          }}>
            {value.cooldownSec > 0 ? `Retour au calme ${fmtShort(value.cooldownSec)}` : '+ Retour au calme'}
          </button>
        </div>
      </div>

      {/* tune the selected step */}
      <div className="rp-panel" key={String(sel)}>
        {sel === 'warmup' || sel === 'cooldown' ? (
          <>
            <div className="rp-panel-h">
              <b>{sel === 'warmup' ? 'Échauffement' : 'Retour au calme'}</b>
              {(sel === 'warmup' ? value.warmupSec : value.cooldownSec) > 0 && (
                <button type="button" className="rp-link" onClick={() => {
                  onChange(sel === 'warmup' ? { ...value, warmupSec: 0 } : { ...value, cooldownSec: 0 });
                  setSel(groups[0].id);
                }}>Retirer</button>
              )}
            </div>
            <div className="rp-steps">
              <DurationStepper label="Durée" sec={sel === 'warmup' ? value.warmupSec : value.cooldownSec} min={0}
                max={sel === 'warmup' ? limits.warmupSec : limits.cooldownSec}
                onChange={(s) => onChange(sel === 'warmup' ? { ...value, warmupSec: s } : { ...value, cooldownSec: s })} />
              <PaceStepper kmh={sel === 'warmup' ? value.warmupSpeedKmh : value.cooldownSpeedKmh}
                onChange={(k) => onChange(sel === 'warmup' ? { ...value, warmupSpeedKmh: k } : { ...value, cooldownSpeedKmh: k })} />
            </div>
          </>
        ) : (
          (() => {
            const gr = selGroup ?? groups[0];
            const i = selIndex >= 0 ? selIndex : 0;
            const dist = gr.effortUnit === 'distance';
            return (
              <>
                <div className="rp-panel-h">
                  <b>{groups.length > 1 ? `Bloc ${i + 1}` : 'Course'}</b>
                  <span className="rp-sum">{groupSummary(gr)}</span>
                </div>
                <div className="rp-seg" role="radiogroup" aria-label="Le bloc se termine">
                  <button type="button" role="radio" aria-checked={!dist} onClick={() => update(gr.id, { effortUnit: 'time' })}>Au temps</button>
                  <button type="button" role="radio" aria-checked={dist} onClick={() => update(gr.id, { effortUnit: 'distance', effortKm: gr.effortKm ?? 1 })}>À la distance</button>
                </div>
                <div className="rp-steps">
                  {dist ? (
                    <Stepper
                      label="Distance"
                      value={fmtKm(gr.effortKm ?? 1)}
                      onDec={() => update(gr.id, { effortKm: clamp(Math.round(((gr.effortKm ?? 1) - ((gr.effortKm ?? 1) <= 2 ? 0.1 : 0.5)) * 10) / 10, 0.1, limits.effortKm) })}
                      onInc={() => update(gr.id, { effortKm: clamp(Math.round(((gr.effortKm ?? 1) + ((gr.effortKm ?? 1) < 2 ? 0.1 : 0.5)) * 10) / 10, 0.1, limits.effortKm) })}
                      decDisabled={(gr.effortKm ?? 1) <= 0.1}
                    />
                  ) : (
                    <DurationStepper label="Effort" sec={gr.effortSec} min={15} max={limits.effortSec} onChange={(effortSec) => update(gr.id, { effortSec })} />
                  )}
                  <PaceStepper kmh={gr.effortSpeedKmh} onChange={(effortSpeedKmh) => update(gr.id, { effortSpeedKmh })} />
                  <Stepper
                    label="Répétitions"
                    value={`× ${gr.repeats}`}
                    onDec={() => update(gr.id, { repeats: clamp(gr.repeats - 1, 1, limits.repeats) })}
                    onInc={() => update(gr.id, { repeats: clamp(gr.repeats + 1, 1, limits.repeats) })}
                    decDisabled={gr.repeats <= 1}
                    incDisabled={gr.repeats >= limits.repeats}
                  />
                  <DurationStepper label="Récup" sec={gr.recoverySec} min={0} max={limits.recoverySec} onChange={(recoverySec) => update(gr.id, { recoverySec })} />
                </div>
                {groups.length > 1 && (
                  <button type="button" className="rp-link danger" onClick={() => {
                    onChange({ ...value, groups: groups.filter(({ id }) => id !== gr.id) });
                    setSel(groups.find(({ id }) => id !== gr.id)!.id);
                  }}>Supprimer ce bloc</button>
                )}
              </>
            );
          })()
        )}
      </div>
      {phases.length === 0 && <p className="en-err" role="status">Ajoute au moins un effort avec une durée ou une distance.</p>}
    </section>
  );
}
