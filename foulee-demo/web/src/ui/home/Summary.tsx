// End-of-session summary (lane D): run cadence story + artist stat, or gym sets/volume, then like/skip per track
// feeding the next playlist (stats/adapters.ts → lane B recordLike / recordSkip).
import { useMemo, useState } from 'react';
import type { Track } from '../../engine';
import { fmtKm, fmtTime } from '../format';
import {
  artistSentence,
  avgCadence,
  avgPaceMinPerKm,
  downsample,
  fmtPct,
  gymHeadline,
  liftSentence,
  deList,
  likedArtists,
  loadTaste,
  repsValue,
  sparkPath,
  styleLabel,
  targetHitPct,
  tasteOf,
  topArtist,
  trackLifts,
  vote,
  type SessionSummary,
  type Taste,
} from '../../stats';
import { fmtMinPerKm } from './logic';
import { CadenceMark } from '../brand';
import { saveMix } from '../../playlist';

const W = 320;
const H = 72;

function Spark({ samples, target }: { samples: NonNullable<SessionSummary['samples']>; target: number | null }) {
  const pts = downsample(samples, 80);
  const p = sparkPath(pts, W, H, target);
  return (
    <div className="sum-card">
      <div className="sum-card-h">
        <b>Ta cadence</b>
        <span className="tnum">
          {p.min}–{p.max} pas/min
        </span>
      </div>
      <svg className="sum-spark" viewBox={`0 0 ${W} ${H}`} preserveAspectRatio="none" role="img" aria-label="Cadence au fil de la course">
        {p.refY !== null && <line x1="0" x2={W} y1={p.refY} y2={p.refY} className="sum-spark-ref" />}
        <polyline points={p.points} className="sum-spark-l" vectorEffect="non-scaling-stroke" />
      </svg>
      <div className="sum-card-f">
        <span>Début</span>
        {target ? <span className="sum-ref-k">— cible {target} pas/min</span> : null}
        <span>Fin</span>
      </div>
    </div>
  );
}

function TrackVotes({ tracks, title, note }: { tracks: Track[]; title: string; note?: string }) {
  const [taste, setTaste] = useState<Taste>(loadTaste);
  const likes = Object.keys(taste.likes).length;
  const skips = Object.keys(taste.skips).length;
  const fav = likedArtists(taste);
  return (
    <div className="en-pl sum-votes">
      <div className="en-pl-h">
        <b>{title}</b>
        <span>{tracks.length} titres</span>
      </div>
      {note && <p className="sum-note">{note}</p>}
      <ul>
        {tracks.slice(0, 12).map((t) => {
          const v = tasteOf(taste, t.id);
          return (
            <li key={t.id}>
              {t.cover ? <img src={t.cover} alt="" /> : <i />}
              <span className="en-pl-m">
                <b>{t.title}</b>
                <span>
                  {t.artist} · {Math.round(t.bpm)} BPM
                </span>
              </span>
              <span className="sum-vote">
                <button aria-pressed={v === 'like'} onClick={() => setTaste(vote(t, 'like'))} aria-label={`J'aime ${t.title}`}>
                  J'aime
                </button>
                <button aria-pressed={v === 'skip'} onClick={() => setTaste(vote(t, 'skip'))} aria-label={`Moins de titres comme ${t.title}`}>
                  Moins de ça
                </button>
              </span>
            </li>
          );
        })}
      </ul>
      <p className="sum-adapt" role="status">
        <span className="sum-badge">Adaptative</span>
        {likes || skips
          ? `Ta prochaine playlist ${fav.length ? `mettra plus ${deList(fav)}` : 'tiendra compte de tes votes'}${skips ? `, et écartera ${skips} titre${skips > 1 ? 's' : ''}` : ''}.`
          : 'Vote pour quelques titres : ta prochaine playlist s’adapte à tes goûts.'}
      </p>
    </div>
  );
}

/** Variant 3 "Natif immersif": the session as a shareable full-colour card (Deezer recap style). */
function Recap({
  kicker,
  title,
  big,
  unit,
  stats,
  tracks,
  saveAs,
}: {
  kicker: string;
  title: string;
  big: string;
  unit: string;
  stats: { v: string; l: string }[];
  tracks: Track[];
  /** name the tracks get when saved as a playlist ("Enregistrer") */
  saveAs: string;
}) {
  const [shared, setShared] = useState<string | null>(null);
  const [saved, setSaved] = useState(false);
  const day = new Date().toLocaleDateString('fr-FR', { weekday: 'long', day: 'numeric', month: 'long' });
  const text = `${title} ${big} ${unit}, ${stats.map((x) => `${x.v} ${x.l}`).join(', ')}. Avec Cadence, ma musique suit ma foulée.`;
  const share = async () => {
    try {
      if (navigator.share) {
        await navigator.share({ title: 'Cadence', text });
        setShared('Partagé');
      } else {
        await navigator.clipboard.writeText(text);
        setShared('Copié');
      }
    } catch {
      setShared(null);
    }
  };
  const covers = tracks.filter((t) => t.cover).slice(0, 5);
  return (
    <>
      <section className="sum-recap" aria-label="Récap de la séance">
        <div className="sum-recap-h">
          <CadenceMark size={26} tile={false} on="#FFFFFF" off="rgba(255,255,255,.25)" head="#0F0D13" />
          <span>{day}</span>
        </div>
        <span className="sum-recap-k">{kicker}</span>
        <div className="sum-recap-big tnum">
          {big}
          <small> {unit}</small>
        </div>
        <div className="sum-recap-s tnum">
          {stats.map((x) => (
            <div key={x.l}>
              <b>{x.v}</b>
              <span>{x.l}</span>
            </div>
          ))}
        </div>
        {covers.length > 0 && (
          <div className="sum-recap-c">
            {covers.map((t) => (
              <img key={t.id} src={t.cover} alt="" />
            ))}
            <span>
              {tracks.length} morceau{tracks.length > 1 ? 'x' : ''}
            </span>
          </div>
        )}
      </section>
      <div className="sum-recap-a">
        <button className="sum-share" onClick={() => void share()}>
          {shared ?? 'Partager'}
        </button>
        {tracks.length > 0 && (
          <button
            className="sum-save"
            aria-pressed={saved}
            disabled={saved}
            onClick={() => {
              saveMix(saveAs, tracks);
              setSaved(true);
            }}
          >
            {saved ? 'Dans Tes playlists' : 'Enregistrer'}
          </button>
        )}
      </div>
    </>
  );
}

function RunBody({ data, head }: { data: SessionSummary; head: { kicker: string; title: string } }) {
  const samples = useMemo(() => data.samples ?? [], [data.samples]);
  const target = data.targetCadence ?? null;
  const lifts = useMemo(() => trackLifts(samples, data.tracks), [samples, data.tracks]);
  const artist = useMemo(() => topArtist(lifts), [lifts]);
  const hit = targetHitPct(samples, target);
  const cad = avgCadence(samples);
  const pace = avgPaceMinPerKm(data.km, data.durationSec);
  const shown = lifts.filter((l) => l.seconds >= 5).slice(0, 3);
  return (
    <>
      <Recap
        kicker={head.kicker}
        title={head.title}
        big={data.km !== undefined ? fmtKm(data.km) : fmtTime(data.durationSec)}
        unit={data.km !== undefined ? 'km' : ''}
        stats={[
          ...(data.km !== undefined ? [{ v: fmtTime(data.durationSec), l: 'durée' }] : []),
          ...(pace !== null ? [{ v: fmtMinPerKm(pace), l: '/km' }] : []),
          { v: cad !== null ? String(cad) : '–', l: 'pas/min' },
        ].slice(0, 3)}
        tracks={data.tracks}
        saveAs={`Course du ${new Date().toLocaleDateString('fr-FR', { day: 'numeric', month: 'long' })}`}
      />
      {target ? (
        <div className="sum-target tnum">
          <b>{hit !== null ? `${Math.round(hit * 100)} %` : target}</b>
          <span>{hit !== null ? `du temps à ${target} pas/min ±4 %` : 'pas/min visés'}</span>
        </div>
      ) : null}

      {samples.length >= 3 ? (
        <Spark samples={samples} target={target} />
      ) : (
        <p className="sum-note">Cadence non enregistrée pour cette course (lance la musique pour l'historique).</p>
      )}

      {shown.length > 0 && (
        <div className="sum-card">
          <div className="sum-card-h">
            <b>Les titres qui t'ont porté</b>
          </div>
          <ul className="sum-lifts">
            {shown.map((l) => (
              <li key={l.track.id}>
                <span>{liftSentence(l)}</span>
                <b className={`tnum ${l.lift >= 2 ? 'up' : l.lift <= -2 ? 'down' : ''}`}>{fmtPct(l.liftPct)}</b>
              </li>
            ))}
          </ul>
        </div>
      )}

      {artist && (
        <div className="sum-artist">
          <span className="sum-artist-k">Stat artiste · vue Deezer for Creators</span>
          <div className="sum-artist-m">
            {artist.bestTrack.cover ? <img src={artist.bestTrack.cover} alt="" /> : <i />}
            <div>
              <b>{artist.artist}</b>
              <span>
                Artiste de ta course · {Math.max(1, Math.round(artist.seconds / 60))} min d'écoute
              </span>
            </div>
          </div>
          <p>{artistSentence(artist)}</p>
          <span className="sum-artist-f">{/^[aeiouyéèêàâîïôûh]/i.test(artist.artist) ? 'Ce qu’' : 'Ce que '}{artist.artist} verrait dans son tableau de bord Cadence (agrégé, anonyme).</span>
        </div>
      )}

      <TrackVotes tracks={data.tracks} title="Tes titres de la course" />
    </>
  );
}

function GymBody({ data, head }: { data: SessionSummary; head: { kicker: string; title: string } }) {
  const g = data.gym;
  const played = !!g && g.tracksPlayed.length > 0;
  return (
    <>
      <Recap
        kicker={head.kicker}
        title={head.title}
        big={g ? `${g.setsDone ?? '–'}/${g.setsPlanned}` : fmtTime(data.durationSec)}
        unit={g ? (g.style === 'hyrox' ? 'blocs' : 'séries') : ''}
        stats={[
          ...(g ? [{ v: fmtTime(data.durationSec), l: 'durée' }] : []),
          ...(g && g.exercisesDone !== null ? [{ v: `${g.exercisesDone}/${g.exercises.length}`, l: g.style === 'hyrox' ? 'stations' : 'exercices' }] : []),
          ...(g && g.volumeKg ? [{ v: `${g.volumeKg.toLocaleString('fr-FR')} kg`, l: 'volume' }] : []),
        ]}
        tracks={data.tracks}
        saveAs={`${g?.style === 'hyrox' ? 'Hyrox' : 'Muscu'} du ${new Date().toLocaleDateString('fr-FR', { day: 'numeric', month: 'long' })}`}
      />
      {g && g.exercises.length > 0 && (
        <div className="sum-card">
          <div className="sum-card-h">
            <b>{g.style === 'hyrox' ? 'Stations' : 'Exercices'}</b>
            <span>{styleLabel(g.style)}</span>
          </div>
          <ul className="sum-ex">
            {g.exercises.map((e, i) => (
              <li key={`${e.name}-${i}`}>
                <span>{e.name}</span>
                <span className="tnum">
                  {e.setsDone}/{e.setsPlanned} séries
                  {e.reps != null && e.reps !== '' ? ` · ${repsValue(e.reps) !== null ? `${e.reps} reps` : e.reps}` : ''}
                  {e.kg ? ` · ${e.kg} kg` : ''}
                </span>
                <i style={{ width: `${Math.min(100, (e.setsDone / Math.max(1, e.setsPlanned)) * 100)}%` }} />
              </li>
            ))}
          </ul>
        </div>
      )}
      <TrackVotes
        tracks={data.tracks}
        title={played ? 'Tes titres de la séance' : 'Ta playlist de séance'}
        note={played ? undefined : 'Titres prévus pour la séance.'}
      />
    </>
  );
}

export function Summary({ data, onHome, onAgain }: { data: SessionSummary; onHome: () => void; onAgain?: () => void }) {
  const gym = data.mode === 'gym';
  const head = gym && data.gym ? gymHeadline(data.gym) : gym ? { kicker: 'Séance terminée', title: 'Bien joué !' } : { kicker: 'Course terminée', title: 'Bien joué !' };
  return (
    <div className="en sum">
      <h1 className="sum-t">{head.title}</h1>
      {gym ? <GymBody data={data} head={head} /> : <RunBody data={data} head={head} />}
      <div className="sum-meta">
        <div>
          <span>Coach</span>
          <b>{data.coachName}</b>
        </div>
        <div>
          <span>Playlist</span>
          <b>{data.playlistName}</b>
        </div>
      </div>
      <div className="en-cta sum-cta">
        {onAgain && (
          <button className="pill-g sum-again" onClick={onAgain}>
            Nouvelle séance
          </button>
        )}
        <button className="en-go" onClick={onHome}>
          Retour à l'accueil
        </button>
      </div>
    </div>
  );
}
