// End-of-session summary.
import { fmtKm, fmtTime } from '../format';
import type { SummaryData } from './RunScreen';

export function Summary({ data, onHome }: { data: SummaryData; onHome: () => void }) {
  const gym = data.mode === 'gym';
  return (
    <div className="en sum">
      <div className="sum-kicker">{gym ? 'Séance muscu terminée' : 'Course terminée'}</div>
      <h1 className="sum-t">Bien joué !</h1>
      <div className="sum-grid tnum">
        <div>
          <b>{fmtTime(data.durationSec)}</b>
          <span>durée</span>
        </div>
        {!gym && data.km !== undefined && (
          <div>
            <b>{fmtKm(data.km)}</b>
            <span>km</span>
          </div>
        )}
        <div>
          <b>{data.tracks.length}</b>
          <span>{gym ? 'morceaux dans la playlist' : 'morceaux joués'}</span>
        </div>
        {data.targetCadence ? (
          <div>
            <b>{data.targetCadence}</b>
            <span>pas/min visés</span>
          </div>
        ) : null}
      </div>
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
      {data.tracks.length > 0 && (
        <div className="en-pl">
          <ul>
            {data.tracks.slice(0, 10).map((t) => (
              <li key={t.id}>
                {t.cover ? <img src={t.cover} alt="" /> : <i />}
                <span className="en-pl-m">
                  <b>{t.title}</b>
                  <span>{t.artist}</span>
                </span>
                <span className="en-pl-b">{Math.round(t.bpm)} BPM</span>
              </li>
            ))}
          </ul>
        </div>
      )}
      <div className="en-cta">
        <button className="en-go" onClick={onHome}>
          Retour à l'accueil
        </button>
      </div>
    </div>
  );
}
