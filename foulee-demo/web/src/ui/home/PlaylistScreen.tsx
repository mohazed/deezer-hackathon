// Playlist page (Daily or Flow mix): hero, track list with 30 s previews, "Courir avec ce mix".
import { useEffect, useRef, useState, type CSSProperties } from 'react';
import type { Track } from '../../engine';
import { fmtMixDuration, mixDuration, mixName, paceHint, type Mix } from '../../playlist';
import { IconBack, IconDumbbell, IconPlay } from './icons';

const BASE = import.meta.env.BASE_URL ?? '/';
const fileUrl = (f: string) => (/^(https?:|blob:|data:|\/)/.test(f) ? f : BASE + f);

/** One shared <audio> for previews: tap a track to hear its hook, tap again to stop. */
function usePreview() {
  const audio = useRef<HTMLAudioElement | null>(null);
  const [playing, setPlaying] = useState<number | null>(null);
  useEffect(
    () => () => {
      audio.current?.pause();
      audio.current = null;
    },
    [],
  );
  const toggle = (t: Track) => {
    if (!audio.current) {
      audio.current = new Audio();
      audio.current.addEventListener('ended', () => setPlaying(null));
    }
    const a = audio.current;
    if (playing === t.id) {
      a.pause();
      setPlaying(null);
      return;
    }
    a.src = fileUrl(t.file);
    const seek = () => {
      try {
        a.currentTime = Math.max(0, Math.min(t.hookStart || 0, (t.duration || 30) - 12));
      } catch {
        /* not seekable yet */
      }
    };
    if (a.readyState >= 1) seek();
    else a.addEventListener('loadedmetadata', seek, { once: true });
    void a.play().catch(() => setPlaying(null));
    setPlaying(t.id);
  };
  const stop = () => {
    audio.current?.pause();
    setPlaying(null);
  };
  return { playing, toggle, stop };
}

export function PlaylistScreen({
  mix,
  onBack,
  onRun,
  onGym,
}: {
  mix: Mix;
  onBack: () => void;
  onRun: () => void;
  onGym: () => void;
}) {
  const { playing, toggle, stop } = usePreview();
  const dur = fmtMixDuration(mixDuration(mix.tracks));
  const go = (f: () => void) => () => {
    stop();
    f();
  };

  return (
    <div className="dz pl">
      <header className="en-top">
        <button className="en-icon" onClick={go(onBack)} aria-label="Retour à l'accueil">
          <IconBack />
        </button>
      </header>

      <section className="pl-hero" style={{ '--pl-c': mix.color } as CSSProperties}>
        <div className="pl-cover" style={{ background: mix.color }}>
          {mix.cover && <img src={mix.cover} alt="" />}
          <span>{mix.title}</span>
        </div>
        <div className="pl-meta">
          <span className="pl-kind">{mix.kind === 'daily' ? 'Fait pour toi' : 'Flow'}</span>
          <h1>{mixName(mix)}</h1>
          <p>{mix.description}</p>
          <span className="pl-count">
            {mix.tracks.length} titres · {dur} · {mix.artists}
          </span>
        </div>
      </section>

      <div className="pl-actions">
        <button className="en-go pl-run" onClick={go(onRun)}>
          {mix.kind === 'daily' ? 'Courir avec ce mix' : 'Courir avec ce Flow'}
        </button>
        <button className="pl-gym" onClick={go(onGym)}>
          <IconDumbbell />
          Muscu
        </button>
      </div>
      <p className="pl-note">La musique suit ta foulée : Cadence choisit dans ce mix le titre au bon BPM.</p>

      <ol className="pl-list">
        {mix.tracks.map((t, i) => {
          const on = playing === t.id;
          return (
            <li key={t.id}>
              <button className={`pl-row${on ? ' on' : ''}`} onClick={() => toggle(t)} aria-pressed={on} aria-label={`${on ? 'Arrêter' : 'Écouter'} ${t.title}, ${t.artist}`}>
                <span className="pl-n">{i + 1}</span>
                <span className="pl-thumb">
                  {t.cover ? <img src={t.cover} alt="" loading="lazy" /> : <i />}
                  <span className="pl-play" aria-hidden="true">
                    {on ? <span className="pl-eq"><i /><i /><i /></span> : <IconPlay size={14} />}
                  </span>
                </span>
                <span className="en-pl-m">
                  <b>{t.title}</b>
                  <span>{t.artist}</span>
                </span>
                <span className="pl-bpm">
                  <b>{Math.round(t.bpm)} BPM</b>
                  <span>{paceHint(t)}</span>
                </span>
              </button>
            </li>
          );
        })}
      </ol>
    </div>
  );
}
