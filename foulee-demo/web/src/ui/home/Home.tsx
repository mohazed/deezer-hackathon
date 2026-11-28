// Fake Deezer home, native Deezer look: header, filter chips, quick access grid, shelves of flat covers,
// mini-player and tab bar. Cadence is one feature in it: a quick access tile and a "Nouveau" cover.
import { DeezerConnect } from './DeezerConnect';
import { useEffect, useMemo, useState } from 'react';
import type { Track } from '../../engine';
import type { MusicPrefs } from '../../session/types';
import { dailyMixes, flowMix, loadCatalog, loadSavedMixes, mixName, savedToMix, type Mix } from '../../playlist';
import { loadTaste, tasteOf, vote } from '../../stats';
import { usePreview } from './usePreview';
import { IconBell, IconExplore, IconGear, IconHeart, IconHome, IconPause, IconPlay, IconSearch } from './icons';
import { CadenceMark, TAGLINE } from '../brand';
import { MixCover } from './MixCover';

type FlowTile = { label: string; color: string; prefs: Pick<MusicPrefs, 'genres' | 'eras'>; description?: string };

/** Flow genre tiles: tapping one opens that genre's Flow playlist page. */
const FLOW_TILES: FlowTile[] = [
  { label: 'Rap US', color: '#2F6BDF', prefs: { genres: ['rap-us'], eras: [] } },
  { label: 'Rap FR', color: '#0E9F74', prefs: { genres: ['rap-fr'], eras: [] } },
  { label: 'R&B', color: '#E8418C', prefs: { genres: ['rnb'], eras: [] } },
  { label: 'Pop', color: '#F2752B', prefs: { genres: ['pop'], eras: [] } },
  { label: 'Électro', color: '#5B4BE0', prefs: { genres: ['electro'], eras: [] } },
  { label: 'Rock', color: '#C8323C', prefs: { genres: ['rock'], eras: [] } },
  { label: 'Années 2000', color: '#D9A300', prefs: { genres: [], eras: ['2000s'] } },
];
/** Flow du jour: every genre, the most energetic picks of the day. */
const FLOW_ALL: FlowTile = {
  label: 'du jour',
  color: '#A238FF',
  prefs: { genres: ['rap-us', 'rap-fr', 'rnb', 'pop', 'electro', 'rock'], eras: [] },
  description: 'Tous les genres, les titres les plus énergiques du jour : le Flow qui te suit à chaque foulée.',
};
const tile = (label: string) => FLOW_TILES.find((t) => t.label === label)!;
/** Small equaliser on the Flow tiles (Deezer's "beats" motif). */
const Beat = () => (
  <span className="dzc-beat" aria-hidden="true">
    <i style={{ height: 10 }} />
    <i style={{ height: 18 }} />
    <i style={{ height: 26 }} />
    <i style={{ height: 14 }} />
  </span>
);

const FILTERS = ['Tout', 'Musique', 'Podcasts', 'Livres audio'] as const;
type Filter = (typeof FILTERS)[number];

export function Home({ onFoulee, onMix, onSettings }: { onFoulee: () => void; onMix: (mix: Mix) => void; onSettings?: () => void }) {
  const [filter, setFilter] = useState<Filter>('Tout');
  const { playing, toggle } = usePreview();
  const [taste, setTaste] = useState(loadTaste);
  const [saved] = useState(loadSavedMixes);
  const [cat, setCat] = useState<Track[]>([]);
  useEffect(() => {
    loadCatalog().then(setCat, () => setCat([]));
  }, []);
  const dailies = useMemo(() => (cat.length ? dailyMixes(cat) : []), [cat]);
  const flow = (t: FlowTile) => () => onMix(flowMix(cat, t));
  const ready = cat.length > 0;
  const np = dailies[0]?.tracks[0] ?? cat[0];
  const mine = useMemo(() => saved.map((x, i) => savedToMix(x, cat, i)).filter((m): m is Mix => !!m), [saved, cat]);
  const music = filter === 'Tout' || filter === 'Musique';

  return (
    <div className="dz">
      <header className="dz-top">
        <div className="dz-avatar" aria-hidden="true">
          M
        </div>
        <h1 className="dz-hello">Bonjour Mohamed</h1>
        <span className="dz-top-i">
          <span aria-hidden="true">
            <IconBell />
          </span>
          {onSettings && (
            <button className="en-icon" aria-label="Réglages des coachs" onClick={onSettings}>
              <IconGear />
            </button>
          )}
        </span>
      </header>

      <div className="dz-chips" role="radiogroup" aria-label="Filtrer l'accueil">
        {FILTERS.map((f) => (
          <button key={f} role="radio" aria-checked={filter === f} className={filter === f ? 'on' : ''} onClick={() => setFilter(f)}>
            {f}
          </button>
        ))}
      </div>

      {!music && (
        <p className="dz-empty">
          Pas de {filter === 'Podcasts' ? 'podcasts' : 'livres audio'} dans cette démo : Cadence fait courir sur de la musique.
          <button className="dz-start" onClick={() => setFilter('Musique')}>
            Voir la musique
          </button>
        </p>
      )}

      {music && (
      <>
      <DeezerConnect />
      <div className="dz-qa">
        <button className="dz-qa-i" onClick={onFoulee}>
          <span className="dz-qa-c dz-qa-cad">
            <CadenceMark size={34} tile={false} on="#FFFFFF" off="rgba(255,255,255,.22)" head="#0F0D13" />
          </span>
          Cadence
        </button>
        <button className="dz-qa-i" disabled={!ready} onClick={flow(FLOW_ALL)}>
          <span className="dz-qa-c" style={{ background: FLOW_ALL.color }}>
            <Beat />
          </span>
          Flow du jour
        </button>
        {dailies.slice(0, 2).map((m) => (
          <button key={m.id} className="dz-qa-i" onClick={() => onMix(m)}>
            <span className="dz-qa-c" style={{ background: m.color }}>
              {m.cover && <img src={m.cover} alt="" loading="lazy" />}
            </span>
            {m.title}
          </button>
        ))}
        {['Rap US', 'Années 2000'].map((l) => (
          <button key={l} className="dz-qa-i" disabled={!ready} onClick={flow(tile(l))}>
            <span className="dz-qa-c dz-qa-t" style={{ background: tile(l).color }}>
              {l}
            </span>
            Flow {l}
          </button>
        ))}
      </div>

      <section className="dz-sec">
        <h2>Nouveau sur Deezer</h2>
        <div className="dz-shelf">
          <div className="dz-cv dz-cv-lg">
            <button className="dz-cv-b" onClick={onFoulee} aria-label="Cadence : commencer">
              <MixCover title="cadence" color="#A238FF" className="dzc-cad">
                <span className="dzc-mark">
                  <CadenceMark size={64} tile={false} on="#FFFFFF" off="rgba(255,255,255,.22)" head="#0F0D13" animated />
                </span>
              </MixCover>
            </button>
            <b>Cadence</b>
            <small>{TAGLINE} Course, muscu, Hyrox.</small>
            <button className="dz-start" onClick={onFoulee}>
              Commencer
            </button>
          </div>
          {['Électro', 'Rock'].map((l) => (
            <button key={l} className="dz-cv" disabled={!ready} onClick={flow(tile(l))}>
              <MixCover title={l} color={tile(l).color} />
              <b>Flow {l}</b>
              <small>Flow, se cale sur ta foulée</small>
            </button>
          ))}
        </div>
      </section>

      <section className="dz-sec">
        <h2>Flow</h2>
        <div className="dz-shelf">
          <button className="dz-cv dz-cv-sm" disabled={!ready} onClick={flow(FLOW_ALL)}>
            <MixCover title="Flow du jour" color={FLOW_ALL.color}>
              <Beat />
            </MixCover>
          </button>
          {FLOW_TILES.map((g) => (
            <button key={g.label} className="dz-cv dz-cv-sm" disabled={!ready} onClick={flow(g)} aria-label={`Flow ${g.label}`}>
              <MixCover title={g.label} color={g.color}>
                <Beat />
              </MixCover>
            </button>
          ))}
        </div>
      </section>

      <section className="dz-sec">
        <h2>Fait pour toi</h2>
        <div className="dz-shelf">
          {dailies.map((m) => (
            <button key={m.id} className="dz-cv" onClick={() => onMix(m)} aria-label={mixName(m)}>
              <MixCover title={m.title} color={m.color} img={m.cover} />
              <b>{m.tagline}</b>
              <small>{m.artists}</small>
            </button>
          ))}
          {!dailies.length && <span className="dz-cv dzc dz-cv-ph" aria-hidden="true" />}
        </div>
      </section>

      {mine.length > 0 && (
        <section className="dz-sec">
          <h2>Tes playlists</h2>
          <div className="dz-shelf">
            {mine.map((m) => (
              <button key={m.id} className="dz-cv" onClick={() => onMix(m)} aria-label={m.title}>
                <MixCover title={m.title} color={m.color} img={m.cover} />
                <b>{m.title}</b>
                <small>{m.tracks.length} titres, {m.artists}</small>
              </button>
            ))}
          </div>
        </section>
      )}
      </>
      )}

      {np && (
        <div className="dz-mini">
          {np.cover ? <img src={np.cover} alt="" /> : <i />}
          <button className="dz-mini-t" onClick={() => dailies[0] && onMix(dailies[0])} aria-label={`Ouvrir ${dailies[0]?.title ?? 'la playlist'}`}>
            <b>{np.title}</b>
            <small>{np.artist}</small>
          </button>
          <button
            className={`en-icon${tasteOf(taste, np.id) === 'like' ? ' on' : ''}`}
            aria-label="Coup de cœur"
            aria-pressed={tasteOf(taste, np.id) === 'like'}
            onClick={() => setTaste(vote(np, 'like'))}
          >
            <IconHeart filled={tasteOf(taste, np.id) === 'like'} />
          </button>
          <button className="en-icon" aria-label={playing === np.id ? "Arrêter l'extrait" : "Écouter l'extrait"} onClick={() => toggle(np)}>
            {playing === np.id ? <IconPause /> : <IconPlay />}
          </button>
        </div>
      )}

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
