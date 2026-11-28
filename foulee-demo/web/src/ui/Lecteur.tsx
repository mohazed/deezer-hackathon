import { useEffect, useState } from 'react';
import type { Engine } from '../engine';
import { useEngineState, usePulseOnChange, useRunStats } from './hooks';
import { countdownGlyph, fmtAllure, fmtKm, fmtTime, rev2 } from './format';
import { ArtistInsight, BeatGrid, Cover, Journal, PreviewLane, Simulator, VoiceRow, type PaceSource } from './parts';
import { useCadenceSensor } from '../sensor/useCadenceSensor';

// phones default to the accelerometer, laptops to the slider
const defaultSource = (): PaceSource =>
  typeof window !== 'undefined' && window.matchMedia?.('(pointer: coarse)').matches ? 'sensor' : 'slider';

/** The single Foulée screen ("Lecteur" direction). `engine` is null while audio loads. */
export function Lecteur({ engine }: { engine: Engine | null }) {
  const s = useEngineState(engine);
  const ready = !!engine;
  const live = ready && s.playing;
  const run = useRunStats(live, s.pace);
  const [starting, setStarting] = useState(false);
  const [sprintFrom, setSprintFrom] = useState<number | null>(null);
  const xfade = usePulseOnChange(s.current?.id, 1800);
  const cd = countdownGlyph(s.voice);
  const r = rev2(s);
  const walkman = live && r.transition === 'walkman';
  const [source, setSource] = useState<PaceSource>(defaultSource);
  const { sensor, enable: enableSensor, disable: disableSensor } = useCadenceSensor((v) => engine?.setPace(v));
  const chooseSource = (src: PaceSource) => {
    setSource(src);
    if (src === 'slider') disableSensor();
  };

  // The engine enters sprint mode at the tap; the sprint track starts on "go".
  // Show "Décompte…" until the track changes (or 8 s pass, as a safety net).
  useEffect(() => {
    if (sprintFrom === null) return;
    const id = setTimeout(() => setSprintFrom(null), 8000);
    return () => clearTimeout(id);
  }, [sprintFrom]);
  const sprintAsked = sprintFrom !== null && s.mode === 'sprint' && s.current?.id === sprintFrom;

  const bpm = s.trackBpm !== null ? Math.round(s.trackBpm) : null;
  const ratio = s.matchRatio;
  const matched = ratio !== null && Math.abs(ratio - 1) <= 0.04;
  const dev = ratio !== null ? Math.abs(Math.round((ratio - 1) * 100)) : 0;
  const warning = live && r.rhythmWarning && s.mode === 'run';
  // during a walkman change the outgoing track is still current: slower runner → tape slows down
  const slowing = bpm !== null && s.pace < bpm * r.stepsPerBeat;

  const start = async () => {
    if (!engine) return;
    setStarting(true);
    try {
      // both inside the same tap: iOS needs the gesture for audio and for the motion permission
      const started = engine.start();
      if (source === 'sensor' && sensor.status === 'off') void enableSensor();
      await started;
    } finally {
      setStarting(false);
    }
  };

  const sprinting = s.mode === 'sprint';
  const sprintLabel = cd || sprintAsked ? 'Décompte…' : sprinting ? 'Sprint en cours' : 'Sprint';

  return (
    <div className="fl">
      <div className="app">
        <header>
          <div className="word">
            Foulée<small>concept pour le hackathon Deezer</small>
          </div>
          <div className="run tnum">
            <span>
              <b>{fmtTime(run.elapsed)}</b> course
            </span>
            <span>
              <b>{fmtKm(run.km)}</b> km
            </span>
            <span>
              <b>{fmtAllure(s.pace)}</b> /km
            </span>
            {live && (
              <button className="link" onClick={() => engine?.stop()}>
                Arrêter
              </button>
            )}
          </div>
        </header>

        <section className="col">
          <div className={`cover-box${walkman ? ` walkman ${slowing ? 'slow' : 'fast'}` : ''}`}>
            <Cover track={live ? s.current : null} className="cover" />
            {walkman && (
              <>
                <div className="tracking" aria-hidden="true" />
                <span className="tag tape">{slowing ? '◀◀ Cassette : on ralentit' : '▶▶ Cassette : on accélère'}</span>
              </>
            )}
            {xfade && live && !walkman && (
              <span className="tag">{r.transition === 'hook' ? 'Refrain pile sur GO' : 'Fondu sur le temps fort'}</span>
            )}
            {cd && <div className="cd">{cd}</div>}
          </div>
          {live && s.current ? (
            <>
              <div className="np">
                <div className="np-l">
                  <div className="np-t">{s.current.title}</div>
                  <div className="np-a">{s.current.artist}</div>
                </div>
                <div className="np-b tnum">
                  {bpm}
                  <small>BPM</small>
                </div>
              </div>
              <PreviewLane track={s.current} positionSec={s.positionSec} />
            </>
          ) : (
            <div className="np">
              <div className="np-l">
                <div className="np-t">{ready ? 'Prêt à courir' : 'Chargement de la musique…'}</div>
                <div className="np-a">
                  {ready
                    ? 'La musique se cale sur ta foulée : morceau à moitié tempo, pas de time-stretch.'
                    : 'Extraits Deezer et analyse des temps'}
                </div>
              </div>
            </div>
          )}
          {live && s.next && (
            <div className="row">
              <Cover track={s.next} className="thumb" />
              <div className="row-m">
                <div>
                  <span className="muted">À suivre · </span>
                  {s.next.title}
                </div>
                <div>
                  {s.next.artist} · {Math.round(s.next.bpm)} BPM
                </div>
              </div>
            </div>
          )}
        </section>

        <section className="col">
          <div className="rule" />
          <div>
            <div className="band tnum">
              <div>
                <div className="band-v">{s.pace}</div>
                <div className="band-u">pas/min, ta foulée</div>
              </div>
              <div className={`band-eq${warning ? ' warn' : ''}`}>{warning || (live && !matched && s.mode === 'run') ? '≠' : '='}</div>
              <div className="band-r">
                <div className={`band-v${walkman ? ' glitch' : ''}`}>{bpm !== null && live ? `${bpm}×${r.stepsPerBeat}` : '—'}</div>
                <div className="band-u">BPM de la musique</div>
              </div>
            </div>
            {live && s.mode === 'recup' && (
              <div className="verdict calm">Récupération : morceau calme, l'allure redescend</div>
            )}
            {warning && (
              <div className="verdict warn" role="status">
                <span className="warn-dot" aria-hidden="true" />
                <span>
                  Tu perds le rythme…
                  <small>Reviens sur le temps, sinon la musique ralentit.</small>
                </span>
              </div>
            )}
            {live && !warning && s.mode !== 'recup' && ratio !== null && (
              <div className={`verdict${matched ? '' : ' off'}`}>
                {matched
                  ? 'Calé : tes pas tombent sur le temps'
                  : `Écart de ${dev} % : nouveau morceau au prochain temps fort`}
              </div>
            )}
          </div>
          <BeatGrid engine={engine} bpm={s.trackBpm} stepsPerBeat={r.stepsPerBeat} />
          <VoiceRow voice={live ? s.voice : null} />
          <Simulator
            pace={s.pace}
            onPace={(v) => engine?.setPace(v)}
            disabled={!ready}
            source={source}
            onSource={chooseSource}
            sensor={sensor}
            onEnableSensor={() => void enableSensor()}
          />
          <nav className="dock" aria-label="Commandes">
            <div className="dock-in">
              {live ? (
                <>
                  <button
                    className="pill primary"
                    aria-pressed={sprinting || sprintAsked || !!cd}
                    disabled={sprinting}
                    onClick={() => {
                      setSprintFrom(s.current?.id ?? null);
                      engine?.sprint();
                    }}
                  >
                    {sprintLabel}
                  </button>
                  <button
                    className="pill sec"
                    role="switch"
                    aria-checked={s.mode === 'recup'}
                    onClick={() => engine?.setRecup(s.mode !== 'recup')}
                  >
                    {s.mode === 'recup' ? 'Reprendre' : 'Récupération'}
                  </button>
                  <button className="pill ghost" onClick={() => engine?.artistCheer()}>
                    Encouragement artiste
                  </button>
                  <button className="pill ghost" onClick={() => engine?.friendCheer()}>
                    Encouragement ami
                  </button>
                </>
              ) : (
                <button className="pill primary wide" disabled={!ready || starting} onClick={() => void start()}>
                  {!ready ? 'Chargement…' : starting ? 'Démarrage…' : 'Démarrer la course'}
                </button>
              )}
            </div>
          </nav>
          <ArtistInsight track={live ? s.current : null} />
          <Journal events={ready ? s.events : []} />
        </section>
      </div>

    </div>
  );
}
