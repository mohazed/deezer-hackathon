import { useEffect, useRef, useState, type PointerEvent as ReactPointerEvent, type ReactNode } from 'react';
import './pace-sheet.css';

interface PaceSheetProps {
  /** The pill's content (cadence mark, live pas/min, music cadence). */
  children: ReactNode;
  warn?: boolean;
  ready: boolean;
  /** live target cadence (spm), null = the music follows the stride */
  target: number | null;
  /** the run's starting target (run goal), null when none */
  start: number | null;
  onNudge: (d: number) => void;
  onSet: (spm: number | null) => void;
  step: number;
}

/** The bottom cadence pill. A tap opens a compact panel above it with every control that changes the pace. */
export function PaceSheet({ children, warn, ready, target, start, onNudge, onSet, step }: PaceSheetProps) {
  const [open, setOpen] = useState(false);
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
        <div className="pace-h">Cadence de la musique</div>
        <div className="pace-step" role="group" aria-label="Cadence cible">
          <button aria-label="Cadence cible : moins" disabled={!ready} onClick={() => onNudge(-step)}>
            −
          </button>
          <span className="pace-v" aria-live="polite">
            {target !== null ? (
              <>
                <b>{Math.round(target)}</b> pas/min cible
              </>
            ) : (
              <>
                <b>ta foulée</b> la musique te suit
              </>
            )}
          </span>
          <button aria-label="Cadence cible : plus" disabled={!ready} onClick={() => onNudge(step)}>
            +
          </button>
        </div>
        <div className="pace-opts">
          {start !== null && (
            <button aria-pressed={atStart} disabled={!ready || atStart} onClick={() => onSet(start)}>
              Cadence de départ · {Math.round(start)}
            </button>
          )}
          <button aria-pressed={target === null} disabled={!ready || target === null} onClick={() => onSet(null)}>
            Suivre ma foulée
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
