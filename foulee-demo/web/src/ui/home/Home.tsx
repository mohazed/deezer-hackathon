// Fake Deezer home (design/FinalHome.dc.html): greeting, Cadence banner, Flow by genre, "Fait pour toi".
import { useEffect, useMemo, useState } from 'react';
import type { Track } from '../../engine';
import type { MusicPrefs } from '../../session/types';
import { dailyMixes, flowMix, loadCatalog, mixName, type Mix } from '../../playlist';
import { IconExplore, IconHeart, IconHome, IconPlay, IconSearch } from './icons';
import { CadenceLogo, SequencerStrip, TAGLINE } from '../brand';

/** Flow genre tiles: tapping one opens that genre's Flow playlist page. */
const FLOW_TILES: { label: string; color: string; prefs: Pick<MusicPrefs, 'genres' | 'eras'> }[] = [
  { label: 'Rap US', color: '#2B4C7E', prefs: { genres: ['rap-us'], eras: [] } },
  { label: 'Rap FR', color: '#1F6F8B', prefs: { genres: ['rap-fr'], eras: [] } },
  { label: 'R&B', color: '#B5446E', prefs: { genres: ['rnb'], eras: [] } },
  { label: 'Pop', color: '#C2452D', prefs: { genres: ['pop'], eras: [] } },
  { label: 'Électro', color: '#2F7D5B', prefs: { genres: ['electro'], eras: [] } },
  { label: 'Rock', color: '#5A4B8F', prefs: { genres: ['rock'], eras: [] } },
  { label: 'Années 2000', color: '#8F6B3E', prefs: { genres: [], eras: ['2000s'] } },
];
/** The Flow orb: every genre, the most energetic picks of the day. */
const FLOW_ALL = {
  label: 'du jour',
  color: '#7E3FBF',
  prefs: { genres: ['rap-us', 'rap-fr', 'rnb', 'pop', 'electro', 'rock'], eras: [] },
  description: 'Tous les genres, les titres les plus énergiques du jour : le Flow qui te suit à chaque foulée.',
};
export function Home({ onFoulee, onMix }: { onFoulee: () => void; onMix: (mix: Mix) => void }) {
  const [cat, setCat] = useState<Track[]>([]);
  useEffect(() => {
    loadCatalog().then(setCat, () => setCat([]));
  }, []);
  const dailies = useMemo(() => (cat.length ? dailyMixes(cat) : []), [cat]);

  return (
    <div className="dz">
      <header className="dz-top">
        <div className="dz-avatar" aria-hidden="true">
          M
        </div>
        <h1 className="dz-hello">Bonjour Mohamed</h1>
      </header>

      <section className="dz-banner">
        <SequencerStrip className="dz-banner-seq" cols={7} rows={3} head={3} />
        <span className="dz-new">Nouveau</span>
        <CadenceLogo size={40} className="dz-banner-t" />
        <span className="dz-banner-s">{TAGLINE} Ton coach et ton DJ, calés sur tes pas.</span>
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
          <button className="dz-flow-h" disabled={!cat.length} onClick={() => onMix(flowMix(cat, FLOW_ALL))}>
            <span className="dz-orb" aria-hidden="true">
              <IconPlay />
            </span>
            <span className="dz-flow-txt">
              <b>Ton Flow, par genre</b>
              <span>Ton Flow du jour, ou un genre</span>
            </span>
          </button>
          <div className="dz-genres">
            {FLOW_TILES.map((g) => (
              <button key={g.label} className="dz-genre" style={{ background: g.color }} disabled={!cat.length} onClick={() => onMix(flowMix(cat, g))}>
                {g.label}
              </button>
            ))}
          </div>
        </div>
      </section>

      <section className="dz-sec">
        <h2>Fait pour toi</h2>
        <div className="dz-daily">
          {dailies.map((m) => (
            <button key={m.id} className="dz-daily-i" onClick={() => onMix(m)} aria-label={mixName(m)}>
              <span className="dz-daily-t" style={{ background: m.color }}>
                {m.cover && <img src={m.cover} alt="" loading="lazy" />}
                <span>{m.title}</span>
              </span>
              <b>{m.tagline}</b>
              <small>{m.artists}</small>
            </button>
          ))}
          {!dailies.length && <span className="dz-daily-t" style={{ background: 'var(--dz-s1)' }} aria-hidden="true" />}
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
