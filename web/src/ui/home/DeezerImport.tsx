// Music sheet add-ons (lane D): import a Deezer playlist (beat analysis progress) and search Deezer titles,
// both adding tracks to the session pool. API from lane B through stats/adapters.ts (guarded).
import { useState } from 'react';
import type { Track } from '../../engine';
import {
  deezerImportAvailable,
  deezerSearchAvailable,
  importDeezer,
  parsePlaylistRef,
  searchTracks,
  type ImportProgress,
} from '../../stats';

export interface ImportedInfo {
  name: string;
  count: number;
  skipped: number;
}

/** Extra tracks first, then the built playlist, without duplicates. */
export function mergePool(extra: Track[], built: Track[]): Track[] {
  const seen = new Set<number>();
  const out: Track[] = [];
  for (const t of [...extra, ...built]) {
    if (seen.has(t.id)) continue;
    seen.add(t.id);
    out.push(t);
  }
  return out;
}

export function DeezerImport({
  extra,
  imported,
  onAdd,
  onImported,
}: {
  extra: Track[];
  imported: ImportedInfo | null;
  onAdd: (tracks: Track[]) => void;
  onImported: (info: ImportedInfo, tracks: Track[]) => void;
}) {
  const [link, setLink] = useState('');
  const [prog, setProg] = useState<ImportProgress | null>(null);
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<string | null>(null);
  const [q, setQ] = useState('');
  const [results, setResults] = useState<Track[] | null>(null);
  const [searching, setSearching] = useState(false);
  const canImport = deezerImportAvailable();
  const canSearch = deezerSearchAvailable();
  const inPool = new Set(extra.map((t) => t.id));

  const runImport = async () => {
    const ref = parsePlaylistRef(link);
    if (!ref) {
      setErr('Colle un lien Deezer (playlist, album, artiste) ou un identifiant de playlist.');
      return;
    }
    setBusy(true);
    setErr(null);
    setProg({ done: 0, total: 0, label: 'Lecture de la playlist' });
    try {
      const r = await importDeezer(ref, setProg);
      if (!r.tracks.length) throw new Error('Aucun titre analysable dans cette playlist.');
      onImported({ name: r.name, count: r.tracks.length, skipped: r.skipped }, r.tracks);
      setLink('');
    } catch (e) {
      setErr(e instanceof Error ? e.message : String(e));
    } finally {
      setBusy(false);
      setProg(null);
    }
  };

  const runSearch = async () => {
    if (!q.trim()) return;
    setSearching(true);
    try {
      setResults(await searchTracks(q));
    } catch {
      setResults([]);
    } finally {
      setSearching(false);
    }
  };

  const pct = prog && prog.total > 0 ? Math.min(100, (prog.done / prog.total) * 100) : null;

  return (
    <>
      <div className="en-dz">
        <div className="en-dz-h">
          <b>Importer une playlist Deezer</b>
          <span>BPM et temps forts analysés</span>
        </div>
        <form
          className="en-ask"
          onSubmit={(e) => {
            e.preventDefault();
            void runImport();
          }}
        >
          <input
            value={link}
            onChange={(e) => setLink(e.target.value)}
            placeholder="deezer.com/playlist/…"
            aria-label="Lien ou identifiant de playlist Deezer"
            inputMode="url"
            disabled={busy}
          />
          <button className="en-send" disabled={busy || !link.trim() || !canImport}>
            {busy ? '…' : 'Importer'}
          </button>
        </form>
        {prog && (
          <div className="en-prog" role="status">
            <span>
              {prog.title ? `« ${prog.title} » · ` : ''}
              {prog.total > 0 ? `Analyse du rythme ${prog.done}/${prog.total}` : (prog.label ?? 'Analyse du rythme…')}
            </span>
            <div className={`en-prog-bar${pct === null ? ' ind' : ''}`}>
              <i style={pct === null ? undefined : { width: `${pct}%` }} />
            </div>
          </div>
        )}
        {imported && !busy && (
          <p className="en-ok">
            « {imported.name} » : {imported.count} titres ajoutés{imported.skipped ? ` · ${imported.skipped} sans extrait ignorés` : ''}
          </p>
        )}
        {!canImport && <p className="en-muted">Import Deezer bientôt disponible dans cette version.</p>}
        {err && <p className="en-err">{err}</p>}
      </div>

      <div className="en-dz">
        <div className="en-dz-h">
          <b>Chercher un titre</b>
          <span>{extra.length ? `${extra.length} ajouté${extra.length > 1 ? 's' : ''}` : 'catalogue Deezer'}</span>
        </div>
        <form
          className="en-ask"
          onSubmit={(e) => {
            e.preventDefault();
            void runSearch();
          }}
        >
          <input value={q} onChange={(e) => setQ(e.target.value)} placeholder="ex. Kendrick Lamar HUMBLE." aria-label="Chercher un titre sur Deezer" />
          <button className="en-send" disabled={searching || !q.trim() || !canSearch}>
            {searching ? '…' : 'Chercher'}
          </button>
        </form>
        {!canSearch && <p className="en-muted">Recherche Deezer bientôt disponible dans cette version.</p>}
        {results && results.length === 0 && !searching && <p className="en-muted">Aucun titre trouvé.</p>}
        {results && results.length > 0 && (
          <ul className="en-res">
            {results.slice(0, 6).map((t) => (
              <li key={t.id}>
                {t.cover ? <img src={t.cover} alt="" /> : <i />}
                <span className="en-pl-m">
                  <b>{t.title}</b>
                  <span>
                    {t.artist}
                    {t.bpm ? ` · ${Math.round(t.bpm)} BPM` : ''}
                  </span>
                </span>
                <button className="en-add" disabled={inPool.has(t.id)} onClick={() => onAdd([t])}>
                  {inPool.has(t.id) ? 'Ajouté' : 'Ajouter'}
                </button>
              </li>
            ))}
          </ul>
        )}
      </div>
    </>
  );
}
