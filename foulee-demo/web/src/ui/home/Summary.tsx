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

function RunBody({ data }: { data: SessionSummary }) {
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
      <div className="sum-grid tnum">
        <div>
          <b>{fmtTime(data.durationSec)}</b>
          <span>durée</span>
        </div>
        {data.km !== undefined && (
          <div>
            <b>{fmtKm(data.km)}</b>
            <span>km</span>
          </div>
        )}
        {pace !== null && (
          <div>
            <b>{fmtMinPerKm(pace)}</b>
            <span>allure moyenne /km</span>
          </div>
        )}
        {cad !== null && (
          <div>
            <b>{cad}</b>
            <span>pas/min en moyenne</span>
          </div>
        )}
        {target ? (
          <div>
            <b>{hit !== null ? `${Math.round(hit * 100)} %` : target}</b>
            <span>{hit !== null ? `du temps à ${target} pas/min ±4 %` : 'pas/min visés'}</span>
          </div>
        ) : null}
        <div>
          <b>{data.tracks.length}</b>
          <span>morceaux joués</span>
        </div>
      </div>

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

function GymBody({ data }: { data: SessionSummary }) {
  const g = data.gym;
  const played = !!g && g.tracksPlayed.length > 0;
  return (
    <>
      <div className="sum-grid tnum">
        <div>
          <b>{fmtTime(data.durationSec)}</b>
          <span>durée</span>
        </div>
        {g && (
          <div>
            <b>
              {g.setsDone ?? '–'}/{g.setsPlanned}
            </b>
            <span>{g.style === 'hyrox' ? 'blocs faits' : 'séries faites'}</span>
          </div>
        )}
        {g && g.exercisesDone !== null && (
          <div>
            <b>
              {g.exercisesDone}/{g.exercises.length}
            </b>
            <span>{g.style === 'hyrox' ? 'stations finies' : 'exercices finis'}</span>
          </div>
        )}
        {g && !(g.style === 'hyrox' && !g.volumeKg) && (
          <div>
            <b>{g.volumeKg !== null ? `${g.volumeKg.toLocaleString('fr-FR')} kg` : '–'}</b>
            <span>{g.volumeKg !== null ? 'volume (séries × reps × kg)' : 'volume : ajoute tes charges'}</span>
          </div>
        )}
      </div>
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
      <div className="sum-kicker">{head.kicker}</div>
      <h1 className="sum-t">{head.title}</h1>
      {gym ? <GymBody data={data} /> : <RunBody data={data} />}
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
