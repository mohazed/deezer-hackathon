import { useEffect, useRef, useState, type PointerEvent as ReactPointerEvent, type ReactNode } from 'react';
import './pace-sheet.css';

export const TARGET_MIN = 120;
export const TARGET_MAX = 200;
/** the slider commits to the engine this long after the last move (one coach line per gesture, not per step) */
const COMMIT_MS = 350;

interface PaceSheetProps {
  /** The pill's content (cadence mark, live pas/min, music cadence). */
  children: ReactNode;
  warn?: boolean;
  ready: boolean;
  /** live target cadence (spm), null = the music follows the stride */
  target: number | null;
  /** the run's starting target (run goal), null when none */
  start: number | null;
  /** where the slider sits while there is no target (the live pace) */
  pace: number;
  onSet: (spm: number | null) => void;
}

/**
 * The bottom cadence pill. A tap opens a compact panel above it with the target-cadence slider. The target
 * only steers the coach: the music keeps following the runner's measured pace.
 */
export function PaceSheet({ children, warn, ready, target, start, pace, onSet }: PaceSheetProps) {
  const [open, setOpen] = useState(false);
  /** value under the thumb while dragging (null = show the engine's target) */
  const [draft, setDraft] = useState<number | null>(null);
  const commitTimer = useRef<number | null>(null);
  const clampT = (v: number) => Math.min(TARGET_MAX, Math.max(TARGET_MIN, Math.round(v)));
  const shown = draft ?? (target !== null ? clampT(target) : clampT(pace));
  const commit = (v: number | null) => {
    if (commitTimer.current != null) window.clearTimeout(commitTimer.current);
    commitTimer.current = null;
    if (v !== null && v !== target) onSet(v);
    setDraft(null);
  };
  const slide = (v: number) => {
    setDraft(v);
    if (commitTimer.current != null) window.clearTimeout(commitTimer.current);
    commitTimer.current = window.setTimeout(() => commit(v), COMMIT_MS);
  };
  useEffect(
    () => () => {
      if (commitTimer.current != null) window.clearTimeout(commitTimer.current);
    },
    [],
  );
  const panel = useRef<HTMLDivElement>(null);
  const drag = useRef<{ y: number; id: number; dy: number; moving: boolean } | null>(null);

  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => e.key === 'Escape' && setOpen(false);
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [open]);

  const setY = (dy: number) => {
    const el = panel.current;
    if (!el) return;
    el.style.transform = dy > 0 ? `translateY(${dy}px)` : '';
    el.style.transition = dy > 0 ? 'none' : '';
  };
  const down = (e: ReactPointerEvent) => {
    if ((e.target as HTMLElement).closest('input')) return; // the slider owns its drags
    drag.current = { y: e.clientY, id: e.pointerId, dy: 0, moving: false };
  };
  const move = (e: ReactPointerEvent) => {
    const d = drag.current;
    if (!d || d.id !== e.pointerId) return;
    d.dy = Math.max(0, e.clientY - d.y);
    if (!d.moving && d.dy > 8) {
      d.moving = true;
      panel.current?.setPointerCapture(e.pointerId);
    }
    if (d.moving) setY(d.dy);
  };
  const up = () => {
    const d = drag.current;
    drag.current = null;
    if (!d?.moving) return;
    setY(0);
    if (d.dy > 40) setOpen(false);
  };

  const atStart = target === start;
  return (
    <div className={`pace${open ? ' open' : ''}`}>
      {open && <div className="pace-scrim" onClick={() => setOpen(false)} aria-hidden="true" />}
      <div
        ref={panel}
        id="pace-panel"
        className="pace-panel tnum"
        role="dialog"
        aria-label="Changer la cadence"
        aria-hidden={!open}
        inert={!open}
        onPointerDown={down}
        onPointerMove={move}
        onPointerUp={up}
        onPointerCancel={up}
      >
        <i className="pace-grab" aria-hidden="true" />
        <div className="pace-h">Cadence cible</div>
        <div className="pace-slide">
          <span className="pace-v" aria-live="polite">
            {target !== null || draft !== null ? (
              <>
                <b>{shown}</b> pas/min
              </>
            ) : (
              <>
                <b>—</b> pas de cible
              </>
            )}
          </span>
          <input
            className="pace-range"
            type="range"
            min={TARGET_MIN}
            max={TARGET_MAX}
            step={1}
            value={shown}
            disabled={!ready}
            aria-label="Cadence cible en pas par minute"
            aria-valuetext={`${shown} pas par minute`}
            onChange={(e) => slide(Number(e.target.value))}
            onPointerUp={(e) => commit(Number((e.target as HTMLInputElement).value))}
            onKeyUp={(e) => commit(Number((e.target as HTMLInputElement).value))}
            style={{ ['--p' as string]: `${((shown - TARGET_MIN) / (TARGET_MAX - TARGET_MIN)) * 100}%` }}
          />
          <div className="pace-scale" aria-hidden="true">
            <span>{TARGET_MIN}</span>
            <span>160</span>
            <span>{TARGET_MAX}</span>
          </div>
          <small className="pace-note">Le coach te guide vers cette cadence · la musique suit ta foulée</small>
        </div>
        <div className="pace-opts">
          {start !== null && (
            <button aria-pressed={atStart} disabled={!ready || atStart} onClick={() => onSet(start)}>
              Cadence de départ · {Math.round(start)}
            </button>
          )}
          <button aria-pressed={target === null} disabled={!ready || target === null} onClick={() => onSet(null)}>
            Sans cible
          </button>
        </div>
      </div>
      <button
        className={`pl-cad pace-pill tnum${warn ? ' warn' : ''}`}
        aria-expanded={open}
        aria-controls="pace-panel"
        aria-label="Cadence : ouvrir les réglages"
        onClick={() => setOpen((o) => !o)}
      >
        {children}
        <span className="pace-tgt">
          {target !== null ? (
            <>
              <b>{Math.round(target)}</b> cible
            </>
          ) : (
            'ta foulée'
          )}
          <svg viewBox="0 0 24 24" width="16" height="16" aria-hidden="true">
            <path d="M6 15l6-6 6 6" fill="none" stroke="currentColor" strokeWidth="2.4" strokeLinecap="round" strokeLinejoin="round" />
          </svg>
        </span>
      </button>
    </div>
  );
}
