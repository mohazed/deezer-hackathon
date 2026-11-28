// Fake Deezer home (design/FinalHome.dc.html): greeting, Foulée banner, Flow by genre, "Fait pour toi".
import { useEffect, useState } from 'react';
import type { Track } from '../../engine';
import type { MusicPrefs } from '../../session/types';
import { loadCatalog } from '../../playlist';
import { IconExplore, IconHeart, IconHome, IconPlay, IconSearch } from './icons';

/** Flow genre tiles: tapping one opens the entry screen with these music prefs. */
const FLOW_TILES: { label: string; color: string; prefs: Pick<MusicPrefs, 'genres' | 'eras'> }[] = [
  { label: 'Rap US', color: '#2B4C7E', prefs: { genres: ['rap-us'], eras: [] } },
  { label: 'Rap FR', color: '#1F6F8B', prefs: { genres: ['rap-fr'], eras: [] } },
  { label: 'R&B', color: '#B5446E', prefs: { genres: ['rnb'], eras: [] } },
  { label: 'Pop', color: '#C2452D', prefs: { genres: ['pop'], eras: [] } },
  { label: 'Électro', color: '#2F7D5B', prefs: { genres: ['electro'], eras: [] } },
  { label: 'Rock', color: '#5A4B8F', prefs: { genres: ['rock'], eras: [] } },
  { label: 'Années 2000', color: '#8F6B3E', prefs: { genres: [], eras: ['2000s'] } },
];
const DAILY_COLORS = ['#3E6B8F', '#7E3FBF', '#8F3E5B', '#2F7D5B', '#8F6B3E'];

export function Home({ onFoulee, onGenre }: { onFoulee: () => void; onGenre: (prefs: MusicPrefs) => void }) {
  const [cat, setCat] = useState<Track[]>([]);
  useEffect(() => {
    loadCatalog().then(setCat, () => setCat([]));
  }, []);
  // One cover per artist so the Daily tiles look different.
  const covers = cat.filter((t, i) => t.cover && cat.findIndex((u) => u.artist === t.artist) === i);

  return (
    <div className="dz">
      <header className="dz-top">
        <div className="dz-avatar" aria-hidden="true">
          M
        </div>
        <h1 className="dz-hello">Bonjour Mohamed</h1>
      </header>

      <section className="dz-banner">
        <svg className="dz-banner-rings" width="200" height="200" viewBox="0 0 220 220" aria-hidden="true">
          <g fill="none" stroke="#fff" strokeWidth="3">
            <circle cx="110" cy="110" r="40" />
            <circle cx="110" cy="110" r="70" />
            <circle cx="110" cy="110" r="100" />
          </g>
        </svg>
        <span className="dz-new">Nouveau</span>
        <span className="dz-banner-t">Foulée</span>
        <span className="dz-banner-s">La musique suit tes pas. Ton coach te parle sur le temps.</span>
        <div className="dz-banner-row">
          <button className="dz-start" onClick={onFoulee}>
            Commencer
          </button>
          <span className="dz-banner-modes">Run · Muscu · Hyrox</span>
        </div>
      </section>

      <section className="dz-sec">
        <h2>Flow</h2>
        <div className="dz-flow">
          <div className="dz-flow-h">
            <div className="dz-orb" aria-hidden="true">
              <IconPlay />
            </div>
            <div className="dz-flow-txt">
              <b>Ton Flow, par genre</b>
              <span>Choisis un genre, Flow fait le reste</span>
            </div>
          </div>
          <div className="dz-genres">
            {FLOW_TILES.map((g) => (
              <button key={g.label} className="dz-genre" style={{ background: g.color }} onClick={() => onGenre({ ...g.prefs, moods: [] })}>
                {g.label}
              </button>
            ))}
          </div>
        </div>
      </section>

      <section className="dz-sec">
        <h2>Fait pour toi</h2>
        <div className="dz-daily">
          {DAILY_COLORS.map((c, i) => {
            const t = covers[i] ?? cat[i];
            return (
              <div key={i} className="dz-daily-t" style={{ background: c }}>
                {t?.cover && <img src={t.cover} alt="" loading="lazy" />}
                <span>Daily {i + 1}</span>
              </div>
            );
          })}
        </div>
      </section>

      <nav className="dz-nav" aria-label="Navigation">
        <span className="on">
          <IconHome />
          Accueil
        </span>
        <span>
          <IconExplore />
          Explorer
        </span>
        <span>
          <IconHeart />
          Favoris
        </span>
        <span>
          <IconSearch />
          Rechercher
        </span>
      </nav>
    </div>
  );
}
