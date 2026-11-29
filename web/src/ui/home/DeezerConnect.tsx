// Home row: connect the Deezer Premium account so sessions play full songs instead of 30 s previews.
// Only shown at http://localhost:3000, the origin the OAuth callback is registered on.
import { loginWithDeezer, logoutDeezer } from '../../deezer/fullTracks';
import { useFullTrackStatus } from '../../deezer/useFullTrackBridge';

const TEXT: Record<string, { title: string; sub: string }> = {
  'logged-out': { title: 'Morceaux complets', sub: 'Connecte ton compte Deezer Premium : fini les extraits de 30 s.' },
  'no-sdk': { title: 'Compte Deezer connecté', sub: 'Lecteur Deezer à installer (jeton JFrog du staff), en attendant : extraits.' },
  ready: { title: 'Morceaux complets activés', sub: 'Ton compte Deezer Premium joue les titres en entier.' },
  'not-configured': { title: 'Morceaux complets', sub: 'Identifiants Deezer manquants dans .env.' },
  error: { title: 'Morceaux complets', sub: 'Connexion Deezer indisponible, extraits de 30 s.' },
};

export function DeezerConnect() {
  const status = useFullTrackStatus();
  if (status === 'checking' || status === 'wrong-origin') return null;
  const t = TEXT[status] ?? TEXT.error;
  const on = status === 'ready' || status === 'no-sdk';
  return (
    <div className={`dz-connect${status === 'ready' ? ' on' : ''}`}>
      <span className="dz-connect-t">
        <b>{t.title}</b>
        <small>{t.sub}</small>
      </span>
      {status === 'logged-out' && (
        <button type="button" className="dz-connect-b" onClick={loginWithDeezer}>
          Se connecter avec Deezer
        </button>
      )}
      {on && (
        <button type="button" className="dz-connect-x" onClick={() => void logoutDeezer()}>
          Déconnexion
        </button>
      )}
    </div>
  );
}
