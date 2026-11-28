// Playlist page (Daily or Flow mix): hero, track list with 30 s previews, "Courir avec ce mix".
import { useEffect, useRef, useState } from 'react';
import type { Track } from '../../engine';
import { fmtMixDuration, mixDuration, mixName, paceHint, type Mix } from '../../playlist';
import { IconBack, IconDumbbell, IconHeart, IconMore, IconPause, IconPlay, IconSearch, IconShare } from './icons';
import { MixCover } from './MixCover';
import { CadenceMark } from '../brand';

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

  const first = mix.tracks[0];
  const playingAny = playing !== null;

  return (
    <div className="dz pls">
      <header className="pls-top">
        <button className="en-icon" onClick={go(onBack)} aria-label="Retour à l'accueil">
          <IconBack />
        </button>
        <span className="pls-top-i" aria-hidden="true">
          <IconSearch />
          <IconMore />
        </span>
      </header>

      <section className="pls-hero">
        <MixCover title={mix.title} color={mix.color} img={mix.cover} className="pls-cover" />
        <div className="pls-meta">
          <h1>{mixName(mix)}</h1>
          <p>{mix.description}</p>
          <p className="pls-count">
            {mix.kind === 'daily' ? 'Fait pour toi' : 'Flow'}, {mix.tracks.length} titres, {dur}
          </p>
        </div>
      </section>

      <div className="pls-acts">
        <span className="pls-deco" aria-hidden="true">
          <IconHeart />
          <IconShare />
        </span>
        <span className="pls-sp" />
        {first && (
          <button
            className="pls-play"
            onClick={() => (playingAny ? stop() : toggle(first))}
            aria-label={playingAny ? 'Arrêter l\'extrait' : `Écouter ${first.title}`}
          >
            {playingAny ? <IconPause /> : <IconPlay />}
          </button>
        )}
      </div>

      <div className="pls-cta">
        <button className="pls-run" onClick={go(onRun)}>
          <CadenceMark size={20} tile={false} on="#FFFFFF" off="rgba(255,255,255,.25)" head="#0F0D13" />
          {mix.kind === 'daily' ? 'Courir avec ce mix' : 'Courir avec ce Flow'}
        </button>
        <button className="pls-gym" onClick={go(onGym)}>
          <IconDumbbell />
          Muscu
        </button>
      </div>
      <p className="pls-note">Cadence choisit dans ce mix le titre au BPM de ta foulée.</p>

      <ol className="pls-list">
        {mix.tracks.map((t) => {
          const on = playing === t.id;
          return (
            <li key={t.id}>
              <button className={`pls-row${on ? ' on' : ''}`} onClick={() => toggle(t)} aria-pressed={on} aria-label={`${on ? 'Arrêter' : 'Écouter'} ${t.title}, ${t.artist}`}>
                <span className="pls-thumb">
                  {t.cover ? <img src={t.cover} alt="" loading="lazy" /> : <i />}
                  {on && (
                    <span className="pls-eq" aria-hidden="true">
                      <i />
                      <i />
                      <i />
                    </span>
                  )}
                </span>
                <span className="pls-m">
                  <b>{t.title}</b>
                  <span>{t.artist}</span>
                </span>
                <span className="pls-bpm tnum">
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
