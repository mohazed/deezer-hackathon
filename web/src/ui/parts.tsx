import { useEffect, useRef, useState } from 'react';
import type { Engine, EngineEvent, Track, VoiceLine } from '../engine';
import type { SensorState } from '../sensor/useCadenceSensor';
import { EVENT_LABEL, VOICE_WHO, fmtTime } from './format';
import { bigCover } from './hooks';
import { CadenceMark } from './brand';

/** Album art with a flat fallback. `big` requests higher-resolution Deezer artwork. */
export function Cover({ track, className, big }: { track: Track | null; className: string; big?: boolean }) {
  const [broken, setBroken] = useState<string[]>([]);
  const urls = track?.cover ? (big ? [bigCover(track.cover), track.cover] : [track.cover]) : [];
  const src = urls.find((u) => !broken.includes(u));
  if (!track || !src) {
    return (
      <div className={`${className} cover-fallback`}>
        {track ? <span>{track.title}</span> : <CadenceMark size={96} animated tile={false} />}
      </div>
    );
  }
  return <img className={className} src={src} alt="" onError={() => setBroken((b) => [...b, src])} />;
}

/** Inline stroke icons (24 px grid), as in the mockups. */
export const Icon = {
  chevron: () => (
    <svg width="24" height="24" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" aria-hidden="true">
      <path d="M6 9l6 6 6-6" />
    </svg>
  ),
  more: () => (
    <svg width="24" height="24" viewBox="0 0 24 24" fill="currentColor" aria-hidden="true">
      <circle cx="5" cy="12" r="2" />
      <circle cx="12" cy="12" r="2" />
      <circle cx="19" cy="12" r="2" />
    </svg>
  ),
  heart: ({ on }: { on: boolean }) => (
    <svg width="26" height="26" viewBox="0 0 24 24" fill={on ? 'currentColor' : 'none'} stroke="currentColor" strokeWidth="2" aria-hidden="true">
      <path d="M12 20s-7-4.5-7-10a4 4 0 0 1 7-2.6A4 4 0 0 1 19 10c0 5.5-7 10-7 10z" />
    </svg>
  ),
  play: () => (
    <svg width="30" height="30" viewBox="0 0 24 24" fill="#0F0D13" aria-hidden="true">
      <path d="M8 5.5v13a1 1 0 0 0 1.5.86l10.5-6.5a1 1 0 0 0 0-1.72L9.5 4.64A1 1 0 0 0 8 5.5z" />
    </svg>
  ),
  pause: () => (
    <svg width="28" height="28" viewBox="0 0 24 24" fill="#0F0D13" aria-hidden="true">
      <rect x="6" y="5" width="4" height="14" rx="1" />
      <rect x="14" y="5" width="4" height="14" rx="1" />
    </svg>
  ),
  close: () => (
    <svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" aria-hidden="true">
      <path d="M6 6l12 12M18 6L6 18" />
    </svg>
  ),
};

/** 30 s preview as a lane, one tick per downbeat (bar) from the beat analysis. */
export function PreviewLane({ track, positionSec }: { track: Track | null; positionSec: number }) {
  const dur = track?.duration || 30;
  const pct = Math.min(100, (positionSec / dur) * 100);
  return (
    <div>
      <div className="lane">
        <div className="lane-rail" />
        {track?.downbeats.map((d) => (
          <i key={d} className="lane-tick" style={{ left: `${(d / dur) * 100}%` }} />
        ))}
        <div className="lane-fill" style={{ width: `${pct}%` }} />
      </div>
      <div className="lane-times tnum">
        <span>{fmtTime(positionSec)}</span>
        <span>extrait de {Math.round(dur)} s · un trait par mesure</span>
      </div>
    </div>
  );
}

const blinkTimers = new WeakMap<Element, ReturnType<typeof setTimeout>>();
function blink(el: Element | null | undefined, ms = 110) {
  if (!el) return;
  el.classList.add('on');
  const old = blinkTimers.get(el);
  if (old) clearTimeout(old);
  blinkTimers.set(el, setTimeout(() => el.classList.remove('on'), ms));
}

/** Beat cells 1-4 above step cells (2 per beat). Flashes via refs, no re-render per beat. */
export function BeatGrid({ engine, bpm, stepsPerBeat }: { engine: Engine | null; bpm: number | null; stepsPerBeat: 1 | 2 }) {
  const beatEls = useRef<(HTMLDivElement | null)[]>([]);
  const stepEls = useRef<(HTMLDivElement | null)[]>([]);
  const bpmRef = useRef(bpm ?? 86);
  useEffect(() => {
    if (bpm) bpmRef.current = bpm;
  }, [bpm]);

  useEffect(() => {
    if (!engine) return;
    let pos = -1;
    let lastDown = performance.now();
    let foot: 'G' | 'D' = 'D';
    const offBeat = engine.onBeat((b) => {
      pos = b.isDownbeat ? 0 : (pos + 1) % 4;
      if (pos === 0) lastDown = performance.now();
      blink(beatEls.current[pos]);
    });
    const offStep = engine.onStep(() => {
      const bar = ((4 * 60) / bpmRef.current) * 1000;
      const phase = ((performance.now() - lastDown) % bar) / bar;
      const el = stepEls.current[Math.round(phase * 8) % 8];
      foot = foot === 'G' ? 'D' : 'G';
      if (el) el.textContent = foot;
      blink(el);
    });
    return () => {
      offBeat();
      offStep();
    };
  }, [engine]);

  return (
    <div className="grid8" aria-label="Temps de la musique et pas, mesure en cours">
      <span className="grid8-lbl">Temps de la mesure</span>
      {[1, 2, 3, 4].map((n, i) => (
        <div key={n} className="beatc" ref={(el) => void (beatEls.current[i] = el)}>
          {n}
        </div>
      ))}
      <span className="grid8-lbl">
        Tes pas (G gauche, D droite) · {stepsPerBeat === 2 ? '2 pas par temps' : '1 pas par temps'}
      </span>
      {Array.from({ length: 8 }, (_, i) => (
        <div key={i} className="stepc" ref={(el) => void (stepEls.current[i] = el)} />
      ))}
    </div>
  );
}

export function VoiceRow({ voice }: { voice: VoiceLine | null }) {
  if (!voice || voice.role === 'countdown') {
    return (
      <div className="voice idle">
        <b>Coach</b>
        <span>parle sur le temps fort, la musique baisse dessous</span>
      </div>
    );
  }
  return (
    <div className="voice" aria-live="polite">
      <b>{VOICE_WHO[voice.role]}</b>
      <span>
        « {voice.text} » <span className="duck">musique baissée</span>
      </span>
    </div>
  );
}

export type PaceSource = 'sensor' | 'slider';

/** Where the pace comes from: the phone's accelerometer, or the slider (laptop / backup). */
export function Simulator({
  pace,
  onPace,
  disabled,
  source,
  onSource,
  sensor,
  onEnableSensor,
}: {
  pace: number;
  onPace: (v: number) => void;
  disabled: boolean;
  source: PaceSource;
  onSource: (s: PaceSource) => void;
  sensor: SensorState;
  onEnableSensor: () => void;
}) {
  return (
    <div className="sim">
      <div className="sim-h">
        <h2>Ta foulée</h2>
        <div className="seg" role="radiogroup" aria-label="Source de la cadence">
          <button role="radio" aria-checked={source === 'sensor'} onClick={() => onSource('sensor')}>
            Capteur
          </button>
          <button role="radio" aria-checked={source === 'slider'} onClick={() => onSource('slider')}>
            Curseur
          </button>
        </div>
      </div>
      {source === 'sensor' ? (
        <SensorPanel sensor={sensor} onEnable={onEnableSensor} />
      ) : (
        <PaceSlider pace={pace} onPace={onPace} disabled={disabled} />
      )}
    </div>
  );
}

const SENSOR_MSG: Record<SensorState['status'], string> = {
  off: 'Téléphone en main ou en poche : la musique suit tes vrais pas.',
  insecure: 'Capteur bloqué : la page doit être en HTTPS. Lance « npm run dev:phone ».',
  unsupported: "Aucun accéléromètre ici. Ouvre l'app sur ton téléphone, ou utilise le curseur.",
  denied: 'Accès refusé. Réglages › Safari › « Mouvement et orientation », puis recharge.',
  waiting: 'Cours ! Je mesure ta cadence…',
  idle: 'Pause détectée : la musique garde ta dernière cadence.',
  tracking: 'Moyenne glissante sur ~4 s : un pas raté ne change pas la musique.',
};

function SensorPanel({ sensor, onEnable }: { sensor: SensorState; onEnable: () => void }) {
  const { status, spm, confidence, steps } = sensor;
  const live = status === 'waiting' || status === 'idle' || status === 'tracking';
  return (
    <div className="sensor">
      {live ? (
        <div className="sensor-row">
          <span key={steps} className={`step-dot${steps ? ' hit' : ''}`} aria-hidden="true" />
          <div className="sensor-v tnum">
            {spm !== null ? Math.round(spm) : '…'}
            <small> pas/min mesurés</small>
          </div>
          <div className="conf" title="Régularité du signal" aria-label={`Régularité ${Math.round(confidence * 100)} %`}>
            <i style={{ width: `${Math.round(Math.min(1, confidence) * 100)}%` }} />
          </div>
        </div>
      ) : (
        <button className="pill sensor-btn" onClick={onEnable} disabled={status === 'insecure' || status === 'unsupported'}>
          Activer l'accéléromètre
        </button>
      )}
      <p className={`sensor-msg${status === 'idle' ? ' warn' : ''}`}>{SENSOR_MSG[status]}</p>
    </div>
  );
}

function PaceSlider({ pace, onPace, disabled }: { pace: number; onPace: (v: number) => void; disabled: boolean }) {
  const p = ((pace - 120) / 80) * 100;
  return (
    <>
      <input
        id="pace"
        type="range"
        min={120}
        max={200}
        step={1}
        value={pace}
        disabled={disabled}
        onChange={(e) => onPace(Number(e.target.value))}
        aria-label="Cadence simulée en pas par minute"
        style={{ ['--p' as string]: `${p}%` }}
      />
      <div className="scale tnum">
        <span>120</span>
        <span>140</span>
        <span>160</span>
        <span>180</span>
        <span>200 pas/min</span>
      </div>
    </>
  );
}

/** Artist-facing insight. Figures are simulated for the demo and say so. */
export function ArtistInsight({ track }: { track: Track | null }) {
  const verse = 168;
  const chorus = 178;
  const pct = Math.round((chorus / verse - 1) * 100);
  const w = (v: number) => `${((v - 140) / 50) * 100}%`;
  return (
    <div className="insight">
      <h2>Pour l'artiste</h2>
      <p>
        Ce refrain fait courir <span className="big">+{pct} %</span> plus vite (simulé)
      </p>
      <div className="bars tnum">
        <span>Couplet</span>
        <div className="bar">
          <i style={{ width: w(verse) }} />
        </div>
        <span>{verse}</span>
        <span>Refrain</span>
        <div className="bar hi">
          <i style={{ width: w(chorus) }} />
        </div>
        <span>{chorus}</span>
        <span className="axis">
          <span>140</span>
          <span>pas/min moyens{track ? `, ${track.title}` : ''}</span>
          <span>190</span>
        </span>
      </div>
    </div>
  );
}

export function Journal({ events }: { events: EngineEvent[] }) {
  return (
    <div>
      <h2>Journal</h2>
      {events.length === 0 ? (
        <p className="empty">Les changements de morceau, les voix et les sprints s'afficheront ici.</p>
      ) : (
        <ul className="log tnum">
          {events
            .slice()
            .reverse()
            .map((e, i) => (
              <li key={`${e.t}-${events.length - i}`} className={e.type}>
                <time>{fmtTime(e.t)}</time>
                <span>
                  {EVENT_LABEL[e.type] && <b>{EVENT_LABEL[e.type]} · </b>}
                  {e.label}
                </span>
              </li>
            ))}
        </ul>
      )}
    </div>
  );
}
