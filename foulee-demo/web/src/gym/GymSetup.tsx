// Gym program editor (entry screen sheet): templates, saved programs, exercises with sets / reps / load / rest,
// timed and distance sets for Hyrox, drag or arrows to reorder, total estimated duration.
import { type PointerEvent as RPointerEvent, useMemo, useRef, useState } from 'react';
import type { ExercisePlan, GymDefaults, GymProgram } from '../session/types';
import {
  EXERCISE_SUGGESTIONS,
  estimateDurationSec,
  exerciseSummary,
  fmtDur,
  fmtKg,
  newExerciseId,
  resolvePlan,
  totalPlanSets,
  withPlan,
} from './plan';
import { type SavedProgram, TEMPLATES, deleteSavedProgram, loadSavedPrograms, programFromTemplate, saveProgram } from './templates';
import { exColor } from './colors';
import './gym.css';

export { EX_COLORS } from './colors';

/** Short rest label for the compact steppers: "1:30", "3 min". */
function fmtRestShort(sec: number): string {
  if (sec <= 0) return 'Enchaîné';
  if (sec < 60) return `${sec} s`;
  return sec % 60 ? `${Math.floor(sec / 60)}:${String(sec % 60).padStart(2, '0')}` : `${sec / 60} min`;
}

function fmtRest(sec: number): string {
  if (sec <= 0) return 'Enchaîné';
  return fmtDur(sec);
}

interface StepperProps {
  label: string;
  value: number;
  min: number;
  max: number;
  step: number;
  format?: (v: number) => string;
  onChange(v: number): void;
  compact?: boolean;
}

function Stepper({ label, value, min, max, step, format, onChange, compact }: StepperProps) {
  const set = (v: number) => onChange(Math.round(Math.min(max, Math.max(min, v)) * 100) / 100);
  return (
    <div className={`gym-stepper${compact ? ' compact' : ''}`}>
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


/** Common settings: from the programme, else from its first lift. */
function defaultsOf(p: GymProgram, plan: ExercisePlan[]): GymDefaults {
  if (p.defaults) return p.defaults;
  const f = plan.find((e) => e.kind !== 'run' && e.kind !== 'station') ?? plan[0];
  return { sets: f?.sets ?? 4, reps: f?.reps ?? 10, restSetSec: f?.restAfterSetSec ?? 90, restExerciseSec: f?.restAfterExerciseSec ?? 150 };
}
const QUICK_REPS: (number | string)[] = [6, 8, 10, 12, 15];

type SetMode = 'reps' | 'chrono' | 'distance';
const modeOf = (e: ExercisePlan): SetMode => (e.durationSec ? 'chrono' : e.distanceLabel ? 'distance' : 'reps');
const REPS_CHIPS: (number | string)[] = [5, 8, 10, 12, 15, '8-10', 'AMRAP'];
const DIST_CHIPS = ['1 km', '500 m', '1000 m', '200 m', '100 m', '80 m', '50 m'];

function ExerciseEditor({
  e,
  hyrox,
  onChange,
  onRemove,
  onDuplicate,
  onReset,
  canRemove,
}: {
  e: ExercisePlan;
  hyrox: boolean;
  onChange(p: Partial<ExercisePlan>): void;
  onRemove(): void;
  onDuplicate(): void;
  onReset?: () => void;
  canRemove: boolean;
}) {
  const mode = modeOf(e);
  const setMode = (m: SetMode) => {
    if (m === mode) return;
    if (m === 'reps') onChange({ durationSec: undefined, distanceLabel: undefined, reps: e.reps ?? 10 });
    if (m === 'chrono') onChange({ durationSec: e.durationSec ?? 60 });
    if (m === 'distance') onChange({ durationSec: undefined, distanceLabel: e.distanceLabel ?? (e.kind === 'run' ? '1 km' : '1000 m') });
  };
  const repsStr = e.reps == null ? '' : `${e.reps}`;
  return (
    <div className="gym-ex-edit">
      <label className="gym-field">
        <span>Nom</span>
        <input
          className="gym-input"
          list="gym-ex-suggest"
          value={e.name}
          placeholder="Ex. Squat"
          onChange={(ev) => onChange({ name: ev.target.value })}
        />
      </label>

      <div className="gym-seg three" role="radiogroup" aria-label="Type de série">
        {(['reps', 'chrono', 'distance'] as const).map((m) => (
          <button key={m} type="button" role="radio" aria-checked={mode === m} className={`gym-seg-btn${mode === m ? ' on' : ''}`} onClick={() => setMode(m)}>
            {m === 'reps' ? 'Répétitions' : m === 'chrono' ? 'Chrono' : 'Distance'}
          </button>
        ))}
      </div>

      <div className="gym-grid2">
        <Stepper compact label={hyrox ? 'Rounds' : 'Séries'} value={e.sets} min={1} max={10} step={1} onChange={(v) => onChange({ sets: v })} />
        <Stepper
          compact
          label="Charge"
          value={e.loadKg ?? 0}
          min={0}
          max={300}
          step={2.5}
          format={(v) => (v > 0 ? `${fmtKg(v)} kg` : 'PDC')}
          onChange={(v) => onChange({ loadKg: v > 0 ? v : undefined })}
        />
      </div>

      {mode === 'reps' && (
        <div className="gym-field">
          <span>Répétitions par série</span>
          <div className="gym-chips">
            {REPS_CHIPS.map((r) => (
              <button key={r} type="button" className={`gym-chip${repsStr === `${r}` ? ' on' : ''}`} onClick={() => onChange({ reps: r })}>
                {r}
              </button>
            ))}
            <input
              className="gym-input small"
              inputMode="text"
              aria-label="Répétitions (libre)"
              value={repsStr}
              placeholder="libre"
              onChange={(ev) => {
                const v = ev.target.value;
                onChange({ reps: /^\d+$/.test(v) ? Number(v) : v || undefined });
              }}
            />
          </div>
        </div>
      )}

      {mode === 'chrono' && (
        <div className="gym-grid2">
          <Stepper
            compact
            label="Durée"
            value={e.durationSec ?? 60}
            min={10}
            max={900}
            step={e.durationSec != null && e.durationSec >= 120 ? 30 : 5}
            format={fmtDur}
            onChange={(v) => onChange({ durationSec: v })}
          />
          <label className="gym-field tight">
            <span>Objectif (option)</span>
            <input
              className="gym-input"
              value={e.distanceLabel ?? ''}
              placeholder="500 m, 20 reps…"
              onChange={(ev) => onChange({ distanceLabel: ev.target.value || undefined })}
            />
          </label>
        </div>
      )}

      {mode === 'distance' && (
        <div className="gym-field">
          <span>Distance</span>
          <div className="gym-chips">
            {DIST_CHIPS.map((d) => (
              <button key={d} type="button" className={`gym-chip${e.distanceLabel === d ? ' on' : ''}`} onClick={() => onChange({ distanceLabel: d })}>
                {d}
              </button>
            ))}
            <input
              className="gym-input small"
              aria-label="Distance (libre)"
              value={e.distanceLabel ?? ''}
              placeholder="libre"
              onChange={(ev) => onChange({ distanceLabel: ev.target.value || undefined })}
            />
          </div>
          <span className="gym-help">Tu appuies sur « Station finie » en arrivant.</span>
        </div>
      )}

      <div className="gym-grid2">
        {e.sets > 1 && (
          <Stepper
            compact
            label="Repos entre séries"
            value={e.restAfterSetSec}
            min={0}
            max={600}
            step={15}
            format={fmtRest}
            onChange={(v) => onChange({ restAfterSetSec: v })}
          />
        )}
        <Stepper
          compact
          label="Repos après l'exercice"
          value={e.restAfterExerciseSec}
          min={0}
          max={900}
          step={15}
          format={fmtRest}
          onChange={(v) => onChange({ restAfterExerciseSec: v })}
        />
      </div>

      <details className="gym-more">
        <summary>Plus d'options</summary>
      <label className="gym-field">
        <span>Notes</span>
        <input className="gym-input" value={e.notes ?? ''} placeholder="Tempo, prise, réglage machine…" onChange={(ev) => onChange({ notes: ev.target.value || undefined })} />
      </label>

      <label className="gym-switch">
        <input type="checkbox" checked={!!e.surprise} onChange={(ev) => onChange({ surprise: ev.target.checked || undefined })} />
        <span className="gym-switch-ui" aria-hidden="true" />
        <span>Chanson surprise sur cet exercice</span>
      </label>
      </details>

      <div className="gym-row end">
        {onReset && (
          <button type="button" className="gym-btn gym-soft small" onClick={onReset}>
            Réglages communs
          </button>
        )}
        <button type="button" className="gym-btn gym-soft small" onClick={onDuplicate}>
          Dupliquer
        </button>
        <button type="button" className="gym-btn gym-danger small" disabled={!canRemove} onClick={onRemove}>
          Supprimer
        </button>
      </div>
    </div>
  );
}

/** The programme as a step grid (DA Cadence): one column per exercise, one dot per set. */
function SetGrid({ plan, max = 6, onPick, active }: { plan: ExercisePlan[]; max?: number; onPick?: (id: string) => void; active?: string | null }) {
  const rows = Math.min(max, Math.max(...plan.map((e) => e.sets), 1));
  return (
    <span className={`gym-grid-seq${onPick ? ' big' : ''}`} aria-hidden={onPick ? undefined : true}>
      {plan.map((e, ci) => {
        const col = (
          <>
            {Array.from({ length: rows }, (_, r) => (
              <i key={r} className={r < Math.min(e.sets, rows) ? 'on' : ''} />
            ))}
          </>
        );
        return onPick ? (
          <button key={e.id} type="button" className={`gym-grid-col${active === e.id ? ' sel' : ''}`} style={{ ['--ex' as string]: exColor(ci) }} aria-label={e.name || 'Exercice'} onClick={() => onPick(e.id)}>
            {col}
          </button>
        ) : (
          <span key={e.id} className="gym-grid-col" style={{ ['--ex' as string]: exColor(ci) }}>{col}</span>
        );
      })}
    </span>
  );
}

const DragIcon = () => (
  <svg width="18" height="18" viewBox="0 0 24 24" fill="currentColor" aria-hidden="true">
    {[6, 12, 18].map((y) => (
      <g key={y}>
        <circle cx="9" cy={y} r="1.7" />
        <circle cx="15" cy={y} r="1.7" />
      </g>
    ))}
  </svg>
);

export function GymSetup(props: { value: GymProgram; onChange(p: GymProgram): void }) {
  const p = props.value;
  const plan = useMemo(() => (p.plan?.length ? p.plan : resolvePlan(p)), [p]);
  const hyrox = p.style === 'hyrox';
  const [open, setOpen] = useState<string | null>(null);
  const [saved, setSaved] = useState<SavedProgram[]>(() => loadSavedPrograms());
  const [saveName, setSaveName] = useState('');
  const [undo, setUndo] = useState<GymProgram | null>(null);
  const [toast, setToast] = useState<string | null>(null);
  const toastTimer = useRef<number | undefined>(undefined);

  const flash = (msg: string) => {
    setToast(msg);
    window.clearTimeout(toastTimer.current);
    toastTimer.current = window.setTimeout(() => {
      setToast(null);
      setUndo(null);
    }, 5000);
  };

  const commit = (next: ExercisePlan[], extra?: Partial<GymProgram>) => props.onChange(withPlan(p, next, extra));
  const defs = defaultsOf(p, plan);
  const COMMON: (keyof ExercisePlan)[] = ['sets', 'reps', 'restAfterSetSec', 'restAfterExerciseSec', 'durationSec', 'distanceLabel'];
  const patch = (id: string, change: Partial<ExercisePlan>) =>
    commit(plan.map((e) => (e.id === id ? { ...e, ...change, custom: e.custom || COMMON.some((k) => k in change) } : e)));
  /** Change a common setting: every lift that was not tuned on its own follows. */
  const setDefaults = (d: Partial<GymDefaults>) => {
    const next = { ...defs, ...d };
    commit(
      plan.map((e) =>
        e.custom || e.kind === 'run' || e.kind === 'station'
          ? e
          : { ...e, sets: next.sets, reps: e.durationSec || e.distanceLabel ? e.reps : next.reps, restAfterSetSec: next.restSetSec, restAfterExerciseSec: next.restExerciseSec },
      ),
      { defaults: next },
    );
  };
  const resetToCommon = (id: string) =>
    commit(plan.map((e) => (e.id === id ? { ...e, custom: false, sets: defs.sets, reps: defs.reps, restAfterSetSec: defs.restSetSec, restAfterExerciseSec: defs.restExerciseSec, durationSec: undefined, distanceLabel: undefined } : e)));
  const quickAdd = (name: string) => {
    const e: ExercisePlan = { id: newExerciseId(), name, sets: defs.sets, reps: defs.reps, restAfterSetSec: defs.restSetSec, restAfterExerciseSec: defs.restExerciseSec, kind: 'lift' };
    commit([...plan, e]);
    flash(`« ${name} » ajouté`);
  };
  const [adding, setAdding] = useState('');
  const remove = (exercise: ExercisePlan) => {
    if (plan.length <= 1) return;
    setUndo(p);
    commit(plan.filter((e) => e.id !== exercise.id));
    if (open === exercise.id) setOpen(null);
    flash(exercise.name ? `« ${exercise.name} » supprimé` : 'Exercice supprimé');
  };
  const move = (from: number, to: number) => {
    if (to < 0 || to >= plan.length || from === to) return;
    const next = [...plan];
    const [it] = next.splice(from, 1);
    next.splice(to, 0, it);
    commit(next);
  };
  const add = (kind: 'lift' | 'run' | 'station') => {
    const e: ExercisePlan =
      kind === 'run'
        ? { id: newExerciseId(), name: 'Run', sets: 1, distanceLabel: '1 km', restAfterSetSec: 0, restAfterExerciseSec: 0, kind: 'run' }
        : kind === 'station'
          ? { id: newExerciseId(), name: 'Wall balls', sets: 1, reps: 50, loadKg: 6, restAfterSetSec: 0, restAfterExerciseSec: 0, kind: 'station' }
          : { id: newExerciseId(), name: '', sets: defs.sets, reps: defs.reps, restAfterSetSec: defs.restSetSec, restAfterExerciseSec: defs.restExerciseSec, kind: 'lift' };
    commit([...plan, e]);
    setOpen(e.id);
  };
  const applyProgram = (next: GymProgram, label: string) => {
    setUndo(p);
    props.onChange(next);
    setOpen(null);
    flash(`Programme « ${label} » chargé`);
  };

  // Drag to reorder (handle only).
  const listRef = useRef<HTMLDivElement>(null);
  const [drag, setDrag] = useState<{ from: number; to: number; dy: number; startY: number; mids: number[]; h: number } | null>(null);
  const onHandleDown = (ev: RPointerEvent<HTMLButtonElement>, i: number) => {
    const rows = [...(listRef.current?.querySelectorAll<HTMLElement>('.gym-ex') ?? [])];
    if (!rows[i]) return;
    ev.currentTarget.setPointerCapture(ev.pointerId);
    const mids = rows.map((r) => {
      const b = r.getBoundingClientRect();
      return b.top + b.height / 2;
    });
    setDrag({ from: i, to: i, dy: 0, startY: ev.clientY, mids, h: rows[i].getBoundingClientRect().height + 8 });
  };
  const onHandleMove = (ev: RPointerEvent<HTMLButtonElement>) => {
    if (!drag) return;
    const dy = ev.clientY - drag.startY;
    const y = drag.mids[drag.from] + dy;
    // Target index = how many other rows have their middle above the dragged row's middle.
    const to = Math.max(0, Math.min(plan.length - 1, drag.mids.filter((m, j) => j !== drag.from && m < y).length));
    setDrag({ ...drag, dy, to });
  };
  const onHandleUp = () => {
    if (drag) move(drag.from, drag.to);
    setDrag(null);
  };
  const shiftFor = (i: number): number => {
    if (!drag || i === drag.from) return 0;
    if (drag.from < drag.to && i > drag.from && i <= drag.to) return -drag.h;
    if (drag.from > drag.to && i >= drag.to && i < drag.from) return drag.h;
    return 0;
  };

  const swipeStart = useRef<{ x: number; y: number; pointerId: number; horizontal: boolean } | null>(null);
  const suppressRowClick = useRef(false);
  const [swipe, setSwipe] = useState<{ id: string; distance: number } | null>(null);
  const clearSwipe = () => {
    swipeStart.current = null;
    setSwipe(null);
  };
  const onSwipeDown = (ev: RPointerEvent<HTMLButtonElement>) => {
    if (!ev.isPrimary || ev.button !== 0) return;
    suppressRowClick.current = false;
    swipeStart.current = { x: ev.clientX, y: ev.clientY, pointerId: ev.pointerId, horizontal: false };
    ev.currentTarget.setPointerCapture(ev.pointerId);
  };
  const onSwipeMove = (ev: RPointerEvent<HTMLButtonElement>, id: string) => {
    const start = swipeStart.current;
    if (!start || start.pointerId !== ev.pointerId) return;
    const left = start.x - ev.clientX;
    const vertical = Math.abs(ev.clientY - start.y);
    if (!start.horizontal) {
      if (vertical > 10 && vertical >= Math.abs(left)) {
        suppressRowClick.current = true;
        clearSwipe();
        return;
      }
      if (left < 10 || left <= vertical) return;
      start.horizontal = true;
      suppressRowClick.current = true;
    }
    const width = ev.currentTarget.closest('.gym-ex')?.clientWidth ?? 0;
    setSwipe({ id, distance: Math.min(Math.max(0, left), width) });
  };
  const onSwipeUp = (ev: RPointerEvent<HTMLButtonElement>, exercise: ExercisePlan) => {
    const start = swipeStart.current;
    if (!start || start.pointerId !== ev.pointerId) return;
    const width = ev.currentTarget.closest('.gym-ex')?.clientWidth ?? 0;
    if (start.horizontal && width > 0 && start.x - ev.clientX >= Math.min(width * 0.45, 180)) remove(exercise);
    clearSwipe();
  };

  const duration = estimateDurationSec(plan);
  const sets = totalPlanSets(plan);
  const activeTpl = p.templateId;
  const inPlan = new Set(plan.map((e) => e.name));
  const suggestions = EXERCISE_SUGGESTIONS.filter((n) => !inPlan.has(n) && n !== 'Run' && (hyrox || !['SkiErg', 'Sled push', 'Sled pull', 'Burpee broad jumps', 'Farmers carry', 'Sandbag lunges', 'Wall balls'].includes(n))).slice(0, 6);

  return (
    <div className="gym-root gym-setup">
      <datalist id="gym-ex-suggest">
        {EXERCISE_SUGGESTIONS.map((n) => (
          <option key={n} value={n} />
        ))}
      </datalist>

      <div className="gym-chips gym-tpl-row" role="radiogroup" aria-label="Programmes prêts">
        {TEMPLATES.filter((t) => t.id !== 'custom').map((t) => (
          <button
            key={t.id}
            type="button"
            role="radio"
            aria-checked={activeTpl === t.id}
            className={`gym-chip${activeTpl === t.id ? ' on' : ''}`}
            onClick={() => applyProgram(programFromTemplate(t.id), t.name)}
          >
            {t.name}
          </button>
        ))}
      </div>

      {saved.length > 0 && (
        <>
          <div className="gym-sec-h">Mes programmes</div>
          <div className="gym-chips">
            {saved.map((sp) => (
              <span key={sp.id} className={`gym-chip saved${p.name === sp.name && !activeTpl ? ' on' : ''}`}>
                <button type="button" onClick={() => applyProgram({ ...sp.program }, sp.name)}>
                  {sp.name}
                </button>
                <button type="button" className="gym-chip-x" aria-label={`Supprimer ${sp.name}`} onClick={() => setSaved(deleteSavedProgram(sp.id))}>
                  ×
                </button>
              </span>
            ))}
          </div>
        </>
      )}

      <div className="gym-summary">
        <div className="gym-summary-top">
          <input
            className="gym-input title"
            aria-label="Nom du programme"
            value={p.name ?? ''}
            placeholder={hyrox ? 'Ma séance Hyrox' : 'Ma séance'}
            onChange={(ev) => commit(plan, { name: ev.target.value || undefined, templateId: undefined })}
          />
          <div className="gym-seg mini" role="radiogroup" aria-label="Style">
            {(['muscu', 'hyrox'] as const).map((s) => (
              <button key={s} type="button" role="radio" aria-checked={p.style === s} className={`gym-seg-btn${p.style === s ? ' on' : ''}`} onClick={() => commit(plan, { style: s })}>
                {s === 'muscu' ? 'Muscu' : 'Hyrox'}
              </button>
            ))}
          </div>
        </div>
        <div className="gym-hero">
          <b className="tnum">≈ {Math.max(1, Math.round(duration / 60))} min</b>
          <span>
            {plan.length} {hyrox ? 'blocs' : 'exercices'} · {sets} {hyrox ? 'rounds' : 'séries'}
          </span>
        </div>
        <SetGrid plan={plan} max={8} active={open} onPick={(id) => setOpen(open === id ? null : id)} />
      </div>

      {!hyrox && (
        <section className="gym-defaults" aria-label="Réglages pour tous les exercices">
          <div className="gym-defaults-h">
            <b>Pour tous les exercices</b>
            <span>Touche un exercice pour le régler à part.</span>
          </div>
          <div className="gym-grid2">
            <Stepper compact label="Séries" value={defs.sets} min={1} max={10} step={1} onChange={(v) => setDefaults({ sets: v })} />
            <Stepper compact label="Repos entre séries" value={defs.restSetSec} min={0} max={600} step={15} format={fmtRestShort} onChange={(v) => setDefaults({ restSetSec: v })} />
          </div>
          <div className="gym-field">
            <span>Répétitions</span>
            <div className="gym-chips">
              {QUICK_REPS.map((r) => (
                <button key={r} type="button" className={`gym-chip${`${defs.reps}` === `${r}` ? ' on' : ''}`} onClick={() => setDefaults({ reps: r })}>
                  {r}
                </button>
              ))}
            </div>
          </div>
          <Stepper compact label="Repos entre exercices" value={defs.restExerciseSec} min={0} max={900} step={15} format={fmtRest} onChange={(v) => setDefaults({ restExerciseSec: v })} />
        </section>
      )}

      <div className="gym-ex-list" ref={listRef}>
        {plan.map((e, i) => {
          const isOpen = open === e.id;
          const dragging = drag?.from === i;
          const canSwipe = !hyrox && plan.length > 1;
          const sliding = swipe?.id === e.id ? swipe : null;
          return (
            <div
              key={e.id}
              className={`gym-ex${isOpen ? ' open' : ''}${dragging ? ' dragging' : ''}${e.kind === 'run' ? ' run' : ''}`}
              style={{ ['--ex' as string]: exColor(i), ...(drag ? { transform: `translateY(${dragging ? drag.dy : shiftFor(i)}px)` } : {}) }}
            >
              <div className="gym-ex-reveal">
                {canSwipe && <div className="gym-ex-delete" aria-hidden="true">Supprimer</div>}
                <div
                  className={`gym-ex-slot${sliding ? ' sliding' : ''}`}
                  style={sliding ? { transform: `translateX(-${sliding.distance}px)` } : undefined}
                >
                  <div className="gym-ex-head">
                    <button
                      type="button"
                      className="gym-ex-handle"
                      aria-label={`Déplacer ${e.name || 'exercice'}`}
                      onPointerDown={(ev) => onHandleDown(ev, i)}
                      onPointerMove={onHandleMove}
                      onPointerUp={onHandleUp}
                      onPointerCancel={() => setDrag(null)}
                    >
                      <DragIcon />
                    </button>
                    <button
                      type="button"
                      className={`gym-ex-main${canSwipe ? ' swipeable' : ''}`}
                      aria-expanded={isOpen}
                      onPointerDown={canSwipe ? onSwipeDown : undefined}
                      onPointerMove={canSwipe ? (ev) => onSwipeMove(ev, e.id) : undefined}
                      onPointerUp={canSwipe ? (ev) => onSwipeUp(ev, e) : undefined}
                      onPointerCancel={canSwipe ? clearSwipe : undefined}
                      onLostPointerCapture={canSwipe ? clearSwipe : undefined}
                      onClick={(ev) => {
                        if (canSwipe && ev.detail > 0 && suppressRowClick.current) {
                          suppressRowClick.current = false;
                          return;
                        }
                        setOpen(isOpen ? null : e.id);
                      }}
                    >
                      <span className="gym-ex-n">{i + 1}</span>
                      <span className="gym-ex-text">
                        <b>
                          {e.name || 'Nouvel exercice'}
                          {e.surprise && <i className="gym-ex-flag">surprise</i>}
                          {e.custom && !hyrox && <i className="gym-ex-flag own">réglé à part</i>}
                        </b>
                        <span className="gym-ex-dots" aria-hidden="true">
                          {Array.from({ length: Math.min(e.sets, 10) }, (_, k) => <i key={k} />)}
                        </span>
                        <span>
                          {exerciseSummary(e)}
                          {e.sets > 1 ? ` · repos ${fmtRest(e.restAfterSetSec)}` : ''}
                        </span>
                      </span>
                    </button>
                    <div className="gym-ex-arrows">
                      <button type="button" aria-label="Monter" disabled={i === 0} onClick={() => move(i, i - 1)}>
                        ▲
                      </button>
                      <button type="button" aria-label="Descendre" disabled={i === plan.length - 1} onClick={() => move(i, i + 1)}>
                        ▼
                      </button>
                    </div>
                  </div>
                  {isOpen && (
                    <ExerciseEditor
                      e={e}
                      hyrox={hyrox}
                      canRemove={plan.length > 1}
                      onChange={(c) => patch(e.id, c)}
                      onRemove={() => remove(e)}
                      onReset={e.custom && !hyrox ? () => resetToCommon(e.id) : undefined}
                      onDuplicate={() => {
                        const copy = { ...e, id: newExerciseId() };
                        const next = [...plan];
                        next.splice(i + 1, 0, copy);
                        commit(next);
                        setOpen(copy.id);
                      }}
                    />
                  )}
                  {!isOpen && i < plan.length - 1 && e.restAfterExerciseSec > 0 && (
                    <div className="gym-ex-rest">Repos {fmtRest(e.restAfterExerciseSec)}</div>
                  )}
                </div>
              </div>
            </div>
          );
        })}
      </div>

      {!hyrox && (
        <section className="gym-quick" aria-label="Ajouter un exercice">
          <b>Ajouter un exercice</b>
          <div className="gym-chips">
            {suggestions.map((n) => (
              <button key={n} type="button" className="gym-chip add" onClick={() => quickAdd(n)}>
                + {n}
              </button>
            ))}
          </div>
          <form
            className="gym-quick-free"
            onSubmit={(ev) => {
              ev.preventDefault();
              if (adding.trim()) quickAdd(adding.trim());
              setAdding('');
            }}
          >
            <input className="gym-input" list="gym-ex-suggest" value={adding} placeholder="Autre exercice…" aria-label="Nom d'un autre exercice" onChange={(ev) => setAdding(ev.target.value)} />
            <button type="submit" className="gym-btn gym-primary small" disabled={!adding.trim()}>Ajouter</button>
          </form>
        </section>
      )}

      <div className="gym-row">
        {hyrox && (
          <button type="button" className="gym-btn gym-add" onClick={() => add('lift')}>
            + Exercice
          </button>
        )}
        {hyrox && (
          <>
            <button type="button" className="gym-btn gym-add" onClick={() => add('run')}>
              + Run
            </button>
            <button type="button" className="gym-btn gym-add" onClick={() => add('station')}>
              + Station
            </button>
          </>
        )}
      </div>

      <details className="gym-more gym-save-wrap">
        <summary>Enregistrer ce programme</summary>
      <div className="gym-save">
        <input
          className="gym-input"
          aria-label="Nom pour enregistrer"
          value={saveName}
          placeholder={p.name ?? 'Nom du programme'}
          onChange={(ev) => setSaveName(ev.target.value)}
        />
        <button
          type="button"
          className="gym-btn gym-primary small"
          onClick={() => {
            const name = saveName.trim() || p.name || 'Ma séance';
            setSaved(saveProgram(name, withPlan(p, plan)));
            props.onChange(withPlan(p, plan, { name, templateId: undefined }));
            setSaveName('');
            setUndo(null);
            flash(`« ${name} » enregistré`);
          }}
        >
          Enregistrer
        </button>
      </div>
      </details>

      {toast && (
        <div className="gym-toast" role="status">
          <span>{toast}</span>
          {undo && (
            <button
              type="button"
              onClick={() => {
                props.onChange(undo);
                setUndo(null);
                setToast(null);
              }}
            >
              Annuler
            </button>
          )}
        </div>
      )}
    </div>
  );
}
