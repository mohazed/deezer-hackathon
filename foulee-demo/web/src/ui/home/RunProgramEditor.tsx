// Run setup, hybrid of the design board: "Séances prêtes" tiles from variant 2 (Natif + identité Cadence),
// then variant 3's "Réglages" list (Natif immersif). The session is drawn as a thin track (width = time,
// height = pace); tap a step or a row to open its − / + steppers. No typing needed.
import { useState, type ReactNode } from 'react';
import { IconChevron } from './icons';
import '../run-setup.css';
import { estimatedRunSeconds, RUN_PROGRAM_LIMITS, runPhases } from '../../session/runProgram';
import type { RunIntervalGroup, RunProgram } from '../../session/types';


/** km/h for a pace in seconds per km (presets are written in runner paces: 300 = 5:00 /km). */
const kmh = (secPerKm: number) => 3600 / secPerKm;
const g = (id: number, p: Partial<RunIntervalGroup>): RunIntervalGroup => ({ id, repeats: 1, effortSec: 600, effortSpeedKmh: 10, recoverySec: 0, ...p });

interface Preset {
  id: string;
  name: string;
  sub: string;
  /** big typographic mark on the card */
  tag: string;
  /** flat cover colour (Deezer playlist tile) */
  from: string;
  to: string;
  program: RunProgram;
}

export const RUN_PRESETS: Preset[] = [
  { id: 'footing', tag: '30′', from: '#0E9F74', to: '#0E9F74', name: 'Footing', sub: '30 min tranquille', program: { warmupSec: 0, warmupSpeedKmh: kmh(400), cooldownSec: 0, cooldownSpeedKmh: kmh(420), groups: [g(1, { effortSec: 1800, effortSpeedKmh: kmh(360) })] } },
  { id: 'fractionne', tag: '10×1′', from: '#A238FF', to: '#A238FF', name: 'Fractionné', sub: '10 × 1 min vite', program: { warmupSec: 600, warmupSpeedKmh: kmh(400), cooldownSec: 300, cooldownSpeedKmh: kmh(420), groups: [g(1, { repeats: 10, effortSec: 60, effortSpeedKmh: kmh(255), recoverySec: 60 })] } },
  { id: 'pyramide', tag: '1-2-3', from: '#2F6BDF', to: '#2F6BDF', name: 'Pyramide', sub: '1-2-3-2-1 min', program: { warmupSec: 600, warmupSpeedKmh: kmh(400), cooldownSec: 300, cooldownSpeedKmh: kmh(420), groups: [
    g(1, { effortSec: 60, effortSpeedKmh: kmh(255), recoverySec: 60 }), g(2, { effortSec: 120, effortSpeedKmh: kmh(265), recoverySec: 60 }), g(3, { effortSec: 180, effortSpeedKmh: kmh(275), recoverySec: 90 }),
    g(4, { effortSec: 120, effortSpeedKmh: kmh(265), recoverySec: 60 }), g(5, { effortSec: 60, effortSpeedKmh: kmh(255), recoverySec: 0 }),
  ] } },
  { id: '10k', tag: '10K', from: '#F2752B', to: '#F2752B', name: '10 km', sub: 'objectif 50 min', program: { warmupSec: 0, warmupSpeedKmh: kmh(400), cooldownSec: 0, cooldownSpeedKmh: kmh(420), groups: [g(1, { effortUnit: 'distance', effortKm: 10, effortSec: 3000, effortSpeedKmh: kmh(300) })] } },
  { id: 'seuil', tag: '3×8′', from: '#E8418C', to: '#E8418C', name: 'Seuil', sub: '3 × 8 min soutenu', program: { warmupSec: 900, warmupSpeedKmh: kmh(400), cooldownSec: 600, cooldownSpeedKmh: kmh(420), groups: [g(1, { repeats: 3, effortSec: 480, effortSpeedKmh: kmh(290), recoverySec: 120 })] } },
  { id: 'longue', tag: '1h15', from: '#D9A300', to: '#D9A300', name: 'Sortie longue', sub: '1 h 15 en endurance', program: { warmupSec: 0, warmupSpeedKmh: kmh(400), cooldownSec: 0, cooldownSpeedKmh: kmh(420), groups: [g(1, { effortSec: 4500, effortSpeedKmh: kmh(380) })] } },
];

// ------------------------------------------------------------------ formatting
const fmtDur = (s: number) => {
  const m = Math.floor(s / 60);
  const r = Math.round(s % 60);
  if (s >= 3600) return `${Math.floor(m / 60)} h ${String(m % 60).padStart(2, '0')}`;
  return r ? `${m}:${String(r).padStart(2, '0')}` : `${m} min`;
};
const paceSec = (kmh?: number) => (kmh ? Math.round(3600 / kmh) : 0);
const fmtPace = (kmh?: number) => {
  const p = paceSec(kmh);
  return p ? `${Math.floor(p / 60)}:${String(p % 60).padStart(2, '0')}` : '—';
};
const fmtKm = (km: number) => `${km.toLocaleString('fr-FR', { maximumFractionDigits: 2 })} km`;
const clamp = (v: number, lo: number, hi: number) => Math.min(hi, Math.max(lo, v));
const snap = (v: number, step: number) => Math.round(v / step) * step;

// ------------------------------------------------------------------ pieces
/** One − value + row inside an opened setting. */
function Stepper({ label, value, onDec, onInc, decDisabled, incDisabled }: {
  label: string;
  value: string;
  onDec: () => void;
  onInc: () => void;
  decDisabled?: boolean;
  incDisabled?: boolean;
}) {
  return (
    <div className="rs-step" role="group" aria-label={label}>
      <span className="rs-step-l">{label}</span>
      <Stp label={label} value={value} onDec={onDec} onInc={onInc} decDisabled={decDisabled} incDisabled={incDisabled} />
    </div>
  );
}

/** Round − / + pair around a value (board `.stp`). */
function Stp({ label, value, onDec, onInc, decDisabled, incDisabled }: {
  label: string;
  value: string;
  onDec: () => void;
  onInc: () => void;
  decDisabled?: boolean;
  incDisabled?: boolean;
}) {
  return (
    <span className="rs-stp">
      <button type="button" aria-label={`${label} : moins`} onClick={onDec} disabled={decDisabled}>−</button>
      <output className="tnum" aria-live="polite">{value}</output>
      <button type="button" aria-label={`${label} : plus`} onClick={onInc} disabled={incDisabled}>+</button>
    </span>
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

/** A settings row (board `.list li`): label, optional sub-line, value + chevron; tap opens its steppers. */
function Row({ id, label, sub, value, open, onToggle, children }: {
  id: string;
  label: string;
  sub?: string;
  value: string;
  open: boolean;
  onToggle: () => void;
  children?: ReactNode;
}) {
  return (
    <li className={`rs-li${open ? ' open' : ''}`}>
      <button type="button" className="rs-row" aria-expanded={open} aria-controls={`rs-${id}`} onClick={onToggle}>
        <span className="rs-l">{label}{sub && <small>{sub}</small>}</span>
        <span className="rs-v tnum">{value}<IconChevron /></span>
      </button>
      {open && <div className="rs-panel" id={`rs-${id}`}>{children}</div>}
    </li>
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
/** Which setting is open: warm-up, cool-down, a block's effort (`e<id>`) or its recovery (`r<id>`). */
type Open = 'warmup' | 'cooldown' | `e${number}` | `r${number}` | null;

export function RunProgramEditor({ value, onChange }: { value: RunProgram; onChange: (program: RunProgram) => void }) {
  const limits = RUN_PROGRAM_LIMITS;
  const { groups } = value;
  const phases = runPhases(value);
  const total = estimatedRunSeconds(phases);
  const km = phases.reduce((s, ph) => s + (ph.unit === 'distance' ? ph.amount : ((ph.speedKmh ?? 0) * ph.amount) / 3600), 0);
  const estimated = phases.some((ph) => ph.unit === 'distance');
  const [open, setOpen] = useState<Open>(null);
  const preset = RUN_PRESETS.find((p) => sameProgram(p.program, value))?.id ?? null;
  const update = (id: number, patch: Partial<RunIntervalGroup>) =>
    onChange({ ...value, groups: groups.map((gr) => (gr.id === id ? { ...gr, ...patch } : gr)) });
  const toggle = (k: Exclude<Open, null>) => setOpen((o) => (o === k ? null : k));
  // Opening an empty warm-up / cool-down switches it on with a sensible length (as the old "+" chips did).
  const openEnd = (which: 'warmup' | 'cooldown') => {
    const sec = which === 'warmup' ? value.warmupSec : value.cooldownSec;
    if (open !== which && sec === 0) onChange(which === 'warmup' ? { ...value, warmupSec: 600 } : { ...value, cooldownSec: 300 });
    toggle(which);
  };

  const addGroup = () => {
    const id = Math.max(...groups.map((gr) => gr.id), 0) + 1;
    const last = groups[groups.length - 1];
    onChange({ ...value, groups: [...groups, g(id, { effortSec: last?.effortSec ?? 300, effortSpeedKmh: last?.effortSpeedKmh ?? 11, recoverySec: last?.recoverySec || 60 })] });
    setOpen(`e${id}`);
  };

  const summary = phases.length
    ? `${estimated ? '≈ ' : ''}${fmtDur(Math.round(total))}${km > 0 ? `, ≈ ${fmtKm(Math.round(km * 10) / 10)}` : ''}`
    : '';

  return (
    <section className="rp rs" aria-labelledby="rp-title">
      <div className="rs-sh">
        <h2 id="rp-title">Séances prêtes</h2>
      </div>

      <div className="rp-presets rs-presets" role="radiogroup" aria-label="Séances prêtes">
        {RUN_PRESETS.map((p) => (
          <button
            key={p.id}
            type="button"
            role="radio"
            aria-checked={preset === p.id}
            className="rp-preset"
            onClick={() => {
              onChange(structuredClone(p.program));
              setOpen(null);
            }}
          >
            <span className="rp-preset-c" style={{ background: p.from }}>
              <em className="tnum">{p.tag}</em>
            </span>
            <b>{p.name}</b>
            <span>{p.sub}</span>
          </button>
        ))}
      </div>

      <div className="rs-sh">
        <h2>Réglages</h2>
        <small className="tnum">{summary}</small>
      </div>

      {/* the session as a thin sequencer track: tap a step to open its setting */}
      <div className="rs-track" role="listbox" aria-label="Étapes de la séance">
        {phases.map((ph, i) => {
          const sec = ph.unit === 'time' ? ph.amount : (3600 * ph.amount) / (ph.speedKmh || 10);
          const gid = groups[(ph.round?.group ?? 1) - 1]?.id ?? 0;
          const owner: Exclude<Open, null> =
            ph.kind === 'warmup' ? 'warmup' : ph.kind === 'cooldown' ? 'cooldown' : ph.kind === 'recovery' ? `r${gid}` : `e${gid}`;
          const h = ph.kind === 'recovery' ? 30 : clamp(((ph.speedKmh ?? 8) - 6) / 10, 0.3, 1) * 100;
          return (
            <button
              key={i}
              type="button"
              role="option"
              aria-selected={open === owner}
              aria-label={`${ph.kind === 'effort' ? 'Course' : ph.kind === 'recovery' ? 'Récupération' : ph.kind === 'warmup' ? 'Échauffement' : 'Retour au calme'} ${fmtDur(Math.round(sec))}`}
              className={`rs-pad k-${ph.kind}${open === owner ? ' on' : ''}`}
              style={{ flexGrow: Math.max(sec, 20) }}
              onClick={() => setOpen(owner)}
            >
              <i style={{ height: `${h}%` }} />
            </button>
          );
        })}
      </div>

      <ul className="rs-list">
        <Row id="warmup" label="Échauffement" value={value.warmupSec > 0 ? fmtDur(value.warmupSec) : 'aucun'} open={open === 'warmup'} onToggle={() => openEnd('warmup')}>
          <DurationStepper label="Durée" sec={value.warmupSec} min={0} max={limits.warmupSec} onChange={(s) => onChange({ ...value, warmupSec: s })} />
          <PaceStepper kmh={value.warmupSpeedKmh} onChange={(k) => onChange({ ...value, warmupSpeedKmh: k })} />
          {value.warmupSec > 0 && (
            <button type="button" className="rs-link" onClick={() => { onChange({ ...value, warmupSec: 0 }); setOpen(null); }}>Retirer l'échauffement</button>
          )}
        </Row>

        {groups.map((gr, i) => {
          const dist = gr.effortUnit === 'distance';
          const name = groups.length > 1 ? `Bloc ${i + 1}` : 'Effort';
          const work = dist ? fmtKm(gr.effortKm ?? 1) : fmtDur(gr.effortSec);
          const eOpen = open === `e${gr.id}`;
          const rOpen = open === `r${gr.id}`;
          return (
            <li key={gr.id} className="rs-group">
              <ul>
                <li className={`rs-li${eOpen ? ' open' : ''}`}>
                  <div className="rs-row rs-row-split">
                    <button type="button" className="rs-l rs-l-btn" aria-expanded={eOpen} aria-controls={`rs-e${gr.id}`} onClick={() => toggle(`e${gr.id}`)}>
                      {name}
                      <small className="tnum">{work} à {fmtPace(gr.effortSpeedKmh)} /km</small>
                    </button>
                    <Stp
                      label={`${name}, répétitions`}
                      value={`×${gr.repeats}`}
                      onDec={() => update(gr.id, { repeats: clamp(gr.repeats - 1, 1, limits.repeats) })}
                      onInc={() => update(gr.id, { repeats: clamp(gr.repeats + 1, 1, limits.repeats) })}
                      decDisabled={gr.repeats <= 1}
                      incDisabled={gr.repeats >= limits.repeats}
                    />
                  </div>
                  {eOpen && (
                    <div className="rs-panel" id={`rs-e${gr.id}`}>
                      <div className="rs-seg" role="radiogroup" aria-label="Le bloc se termine">
                        <button type="button" role="radio" aria-checked={!dist} onClick={() => update(gr.id, { effortUnit: 'time' })}>Au temps</button>
                        <button type="button" role="radio" aria-checked={dist} onClick={() => update(gr.id, { effortUnit: 'distance', effortKm: gr.effortKm ?? 1 })}>À la distance</button>
                      </div>
                      {dist ? (
                        <Stepper
                          label="Distance"
                          value={fmtKm(gr.effortKm ?? 1)}
                          onDec={() => update(gr.id, { effortKm: clamp(Math.round(((gr.effortKm ?? 1) - ((gr.effortKm ?? 1) <= 2 ? 0.1 : 0.5)) * 10) / 10, 0.1, limits.effortKm) })}
                          onInc={() => update(gr.id, { effortKm: clamp(Math.round(((gr.effortKm ?? 1) + ((gr.effortKm ?? 1) < 2 ? 0.1 : 0.5)) * 10) / 10, 0.1, limits.effortKm) })}
                          decDisabled={(gr.effortKm ?? 1) <= 0.1}
                        />
                      ) : (
                        <DurationStepper label="Durée" sec={gr.effortSec} min={15} max={limits.effortSec} onChange={(effortSec) => update(gr.id, { effortSec })} />
                      )}
                      <PaceStepper kmh={gr.effortSpeedKmh} onChange={(effortSpeedKmh) => update(gr.id, { effortSpeedKmh })} />
                      {groups.length > 1 && (
                        <button type="button" className="rs-link danger" onClick={() => {
                          onChange({ ...value, groups: groups.filter(({ id }) => id !== gr.id) });
                          setOpen(null);
                        }}>Supprimer ce bloc</button>
                      )}
                    </div>
                  )}
                </li>
                <Row id={`r${gr.id}`} label="Récupération" sub={groups.length > 1 ? `Bloc ${i + 1}` : undefined}
                  value={gr.recoverySec > 0 ? fmtDur(gr.recoverySec) : 'aucune'} open={rOpen} onToggle={() => toggle(`r${gr.id}`)}>
                  <DurationStepper label="Durée" sec={gr.recoverySec} min={0} max={limits.recoverySec} onChange={(recoverySec) => update(gr.id, { recoverySec })} />
                </Row>
              </ul>
            </li>
          );
        })}

        {groups.length < limits.groups && (
          <li className="rs-li">
            <button type="button" className="rs-add" onClick={addGroup}><i aria-hidden="true">+</i>Ajouter un bloc</button>
          </li>
        )}

        <Row id="cooldown" label="Retour au calme" value={value.cooldownSec > 0 ? fmtDur(value.cooldownSec) : 'aucun'} open={open === 'cooldown'} onToggle={() => openEnd('cooldown')}>
          <DurationStepper label="Durée" sec={value.cooldownSec} min={0} max={limits.cooldownSec} onChange={(s) => onChange({ ...value, cooldownSec: s })} />
          <PaceStepper kmh={value.cooldownSpeedKmh} onChange={(k) => onChange({ ...value, cooldownSpeedKmh: k })} />
          {value.cooldownSec > 0 && (
            <button type="button" className="rs-link" onClick={() => { onChange({ ...value, cooldownSec: 0 }); setOpen(null); }}>Retirer le retour au calme</button>
          )}
        </Row>
      </ul>
      {phases.length === 0 && <p className="en-err" role="status">Ajoute au moins un effort avec une durée ou une distance.</p>}
    </section>
  );
}
