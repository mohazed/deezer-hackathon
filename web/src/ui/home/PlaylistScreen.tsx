// Playlist page (Daily, Flow or a saved playlist), native Deezer: hero, actions, 30 s previews, and editing like
// a Deezer playlist of your own: swipe a row left to remove it, "⋯" track menu, "Modifier" mode with drag
// handles and remove buttons, "Réinitialiser". Edits persist per mix and day and go into the session.
import { useEffect, useMemo, useRef, useState, type PointerEvent as RPointerEvent } from 'react';
import type { Track } from '../../engine';
import {
  applyMixEdit,
  artistLine,
  clearMixEdit,
  dayKey,
  deleteSavedMix,
  fmtMixDuration,
  isEdited,
  loadMixEdit,
  mixDuration,
  mixName,
  moveInMix,
  paceHint,
  removeFromMix,
  saveMixEdit,
  type Mix,
  type MixEdit,
} from '../../playlist';
import { loadTaste, tasteOf, vote, type Taste } from '../../stats';
import { IconBack, IconClose, IconDumbbell, IconHeart, IconMore, IconPause, IconPlay, IconSearch, IconShare, IconShuffle } from './icons';
import { MixCover } from './MixCover';
import { CadenceMark } from '../brand';
import { usePreview } from './usePreview';

const FAV_KEY = 'cadence.favMixes';
function loadFavs(): string[] {
  try {
    const v = JSON.parse(localStorage.getItem(FAV_KEY) ?? '[]');
    return Array.isArray(v) ? v : [];
  } catch {
    return [];
  }
}
function saveFavs(ids: string[]) {
  try {
    localStorage.setItem(FAV_KEY, JSON.stringify(ids));
  } catch {
    /* blocked */
  }
}

/** Share text, or copy it when the Web Share API is missing. Returns the toast to show. */
export async function shareText(title: string, text: string): Promise<string | null> {
  try {
    if (navigator.share) {
      await navigator.share({ title, text });
      return null;
    }
    await navigator.clipboard.writeText(`${title} : ${text}`);
    return 'Lien copié';
  } catch {
    return null;
  }
}

type Sheet = { kind: 'mix' } | { kind: 'track'; track: Track } | null;

export function PlaylistScreen({
  mix,
  onBack,
  onRun,
  onGym,
}: {
  mix: Mix;
  onBack: () => void;
  /** start a session with the mix as the user edited it */
  onRun: (edited: Mix) => void;
  onGym: (edited: Mix) => void;
}) {
  const { playing, toggle, stop } = usePreview();
  const day = mix.kind === 'saved' ? 'all' : dayKey();
  const [edit, setEditRaw] = useState<MixEdit | null>(() => loadMixEdit(mix.id, day));
  const setEdit = (e: MixEdit | null) => {
    setEditRaw(e);
    if (e) saveMixEdit(mix.id, day, e);
    else clearMixEdit(mix.id, day);
  };
  const tracks = useMemo(() => applyMixEdit(mix.tracks, edit), [mix.tracks, edit]);
  const edited: Mix = useMemo(() => (tracks === mix.tracks ? mix : { ...mix, tracks, artists: artistLine(tracks) }), [mix, tracks]);
  const dur = fmtMixDuration(mixDuration(tracks));

  const [editing, setEditing] = useState(false);
  const [query, setQuery] = useState<string | null>(null);
  const [sheet, setSheet] = useState<Sheet>(null);
  const [shuffle, setShuffle] = useState(false);
  const [favs, setFavs] = useState<string[]>(loadFavs);
  const [taste, setTaste] = useState<Taste>(loadTaste);
  const [toast, setToast] = useState<{ msg: string; undo?: MixEdit | null } | null>(null);
  const toastTimer = useRef<number | undefined>(undefined);
  const flash = (msg: string, undo?: MixEdit | null) => {
    setToast({ msg, undo });
    window.clearTimeout(toastTimer.current);
    toastTimer.current = window.setTimeout(() => setToast(null), 4500);
  };
  useEffect(() => () => window.clearTimeout(toastTimer.current), []);

  const go = (f: (m: Mix) => void) => () => {
    stop();
    f(edited);
  };
  const remove = (t: Track) => {
    if (tracks.length <= 1) {
      flash('Garde au moins un titre');
      return;
    }
    const before = edit;
    if (playing === t.id) stop();
    setEdit(removeFromMix(edit, tracks, t.id));
    flash(`« ${t.title} » retiré de la playlist`, before ?? null);
  };
  const move = (from: number, to: number) => setEdit(moveInMix(edit, tracks, from, to));
  const fav = favs.includes(mix.id);
  const playAll = () => {
    if (playing !== null) return stop();
    const t = shuffle ? tracks[Math.floor(Math.random() * tracks.length)] : tracks[0];
    if (t) toggle(t);
  };
  const share = async () => {
    const msg = await shareText(mixName(mix), `${tracks.length} titres, ${mix.artists}. La musique suit ta foulée avec Cadence.`);
    if (msg) flash(msg);
  };

  const q = query?.trim().toLowerCase() ?? '';
  const shown = q ? tracks.filter((t) => `${t.title} ${t.artist}`.toLowerCase().includes(q)) : tracks;

  // ---- drag to reorder (edit mode, handle only)
  const listRef = useRef<HTMLOListElement>(null);
  const [drag, setDrag] = useState<{ from: number; to: number; dy: number; startY: number; mids: number[]; h: number } | null>(null);
  const onHandleDown = (ev: RPointerEvent<HTMLButtonElement>, i: number) => {
    const rows = [...(listRef.current?.querySelectorAll<HTMLElement>('.pls-li') ?? [])];
    if (!rows[i]) return;
    ev.currentTarget.setPointerCapture(ev.pointerId);
    const mids = rows.map((r) => {
      const b = r.getBoundingClientRect();
      return b.top + b.height / 2;
    });
    setDrag({ from: i, to: i, dy: 0, startY: ev.clientY, mids, h: rows[i].getBoundingClientRect().height });
  };
  const onHandleMove = (ev: RPointerEvent<HTMLButtonElement>) => {
    if (!drag) return;
    const dy = ev.clientY - drag.startY;
    const y = drag.mids[drag.from] + dy;
    const to = Math.max(0, Math.min(tracks.length - 1, drag.mids.filter((m, j) => j !== drag.from && m < y).length));
    setDrag({ ...drag, dy, to });
  };
  const onHandleUp = () => {
    if (drag) move(drag.from, drag.to);
    setDrag(null);
  };
  const shiftFor = (i: number) => {
    if (!drag || i === drag.from) return 0;
    if (drag.from < drag.to && i > drag.from && i <= drag.to) return -drag.h;
    if (drag.from > drag.to && i >= drag.to && i < drag.from) return drag.h;
    return 0;
  };

  // ---- swipe a row left to remove it (normal mode)
  const swipeStart = useRef<{ x: number; y: number; id: number; pointer: number; horizontal: boolean } | null>(null);
  const suppressClick = useRef(false);
  const [swipe, setSwipe] = useState<{ id: number; dx: number } | null>(null);
  const endSwipe = () => {
    swipeStart.current = null;
    setSwipe(null);
  };
  const onRowDown = (ev: RPointerEvent<HTMLButtonElement>, id: number) => {
    if (!ev.isPrimary || ev.button !== 0) return;
    suppressClick.current = false;
    swipeStart.current = { x: ev.clientX, y: ev.clientY, id, pointer: ev.pointerId, horizontal: false };
  };
  const onRowMove = (ev: RPointerEvent<HTMLButtonElement>) => {
    const st = swipeStart.current;
    if (!st || st.pointer !== ev.pointerId) return;
    const left = st.x - ev.clientX;
    const vert = Math.abs(ev.clientY - st.y);
    if (!st.horizontal) {
      if (vert > 10 && vert >= Math.abs(left)) return endSwipe();
      if (left < 10 || left <= vert) return;
      st.horizontal = true;
      suppressClick.current = true;
      ev.currentTarget.setPointerCapture(ev.pointerId);
    }
    setSwipe({ id: st.id, dx: Math.max(0, Math.min(left, ev.currentTarget.clientWidth)) });
  };
  const onRowUp = (ev: RPointerEvent<HTMLButtonElement>, t: Track) => {
    const st = swipeStart.current;
    if (!st || st.pointer !== ev.pointerId) return;
    const w = ev.currentTarget.clientWidth;
    if (st.horizontal && st.x - ev.clientX >= Math.min(w * 0.4, 150)) remove(t);
    endSwipe();
  };

  return (
    <div className="dz pls">
      {editing ? (
        <header className="pls-top pls-editbar">
          <button className="pls-txt" onClick={() => setEdit(null)} disabled={!isEdited(edit)}>
            Réinitialiser
          </button>
          <b>Modifier</b>
          <button className="pls-txt on" onClick={() => setEditing(false)}>
            OK
          </button>
        </header>
      ) : (
        <header className="pls-top">
          <button className="en-icon" onClick={() => { stop(); onBack(); }} aria-label="Retour à l'accueil">
            <IconBack />
          </button>
          <span className="pls-top-i">
            <button className="en-icon" aria-label="Rechercher dans la playlist" aria-pressed={query !== null} onClick={() => setQuery(query === null ? '' : null)}>
              <IconSearch />
            </button>
            <button className="en-icon" aria-label="Options de la playlist" onClick={() => setSheet({ kind: 'mix' })}>
              <IconMore />
            </button>
          </span>
        </header>
      )}

      {query !== null && !editing && (
        <div className="pls-search">
          <IconSearch />
          <input autoFocus value={query} onChange={(e) => setQuery(e.target.value)} placeholder="Rechercher dans la playlist" aria-label="Rechercher dans la playlist" />
          <button className="en-icon" aria-label="Fermer la recherche" onClick={() => setQuery(null)}>
            <IconClose />
          </button>
        </div>
      )}

      {!editing && (
        <>
          <section className="pls-hero">
            <MixCover title={mix.title} color={mix.color} img={mix.cover} className="pls-cover" />
            <div className="pls-meta">
              <h1>{mixName(mix)}</h1>
              <p>{mix.description}</p>
              <p className="pls-count">
                {mix.kind === 'daily' ? 'Fait pour toi' : mix.kind === 'flow' ? 'Flow' : 'Ta playlist'}, {tracks.length} titres, {dur}
                {isEdited(edit) ? ', modifiée' : ''}
              </p>
            </div>
          </section>

          <div className="pls-acts">
            <button
              className={`en-icon pls-fav${fav ? ' on' : ''}`}
              aria-label={fav ? 'Retirer des favoris' : 'Ajouter aux favoris'}
              aria-pressed={fav}
              onClick={() => {
                const next = fav ? favs.filter((x) => x !== mix.id) : [...favs, mix.id];
                setFavs(next);
                saveFavs(next);
                flash(fav ? 'Retirée de tes favoris' : 'Ajoutée à tes favoris');
              }}
            >
              <IconHeart filled={fav} />
            </button>
            <button className="en-icon" aria-label="Partager" onClick={() => void share()}>
              <IconShare />
            </button>
            <button className="pls-txt" onClick={() => { setEditing(true); setQuery(null); stop(); }}>
              Modifier
            </button>
            <span className="pls-sp" />
            <button className={`en-icon pls-shuf${shuffle ? ' on' : ''}`} aria-label="Lecture aléatoire" aria-pressed={shuffle} onClick={() => setShuffle(!shuffle)}>
              <IconShuffle />
            </button>
            <button className="pls-play" onClick={playAll} aria-label={playing !== null ? "Arrêter l'extrait" : 'Écouter la playlist'}>
              {playing !== null ? <IconPause /> : <IconPlay />}
            </button>
          </div>

          <div className="pls-cta">
            <button className="pls-run" onClick={go(onRun)}>
              <CadenceMark size={20} tile={false} on="#FFFFFF" off="rgba(255,255,255,.25)" head="#0F0D13" />
              {mix.kind === 'flow' ? 'Courir avec ce Flow' : 'Courir avec ce mix'}
            </button>
            <button className="pls-gym" onClick={go(onGym)}>
              <IconDumbbell />
              Muscu
            </button>
          </div>
          <p className="pls-note">Cadence choisit dans ce mix le titre au BPM de ta foulée. Glisse un titre vers la gauche pour le retirer.</p>
        </>
      )}

      <ol className={`pls-list${editing ? ' editing' : ''}`} ref={listRef}>
        {shown.map((t, i) => {
          const on = playing === t.id;
          const dragging = drag?.from === i;
          const dx = swipe?.id === t.id ? swipe.dx : 0;
          return (
            <li
              key={t.id}
              className={`pls-li${dragging ? ' dragging' : ''}${dx ? ' sliding' : ''}`}
              style={drag ? { transform: `translateY(${dragging ? drag.dy : shiftFor(i)}px)` } : undefined}
            >
              {!editing && <span className="pls-del" aria-hidden="true">Retirer</span>}
              <div className="pls-slot" style={dx ? { transform: `translateX(-${dx}px)` } : undefined}>
                {editing && (
                  <button className="pls-minus" aria-label={`Retirer ${t.title}`} onClick={() => remove(t)}>
                    <i />
                  </button>
                )}
                <button
                  className={`pls-row${on ? ' on' : ''}`}
                  onPointerDown={editing ? undefined : (ev) => onRowDown(ev, t.id)}
                  onPointerMove={editing ? undefined : onRowMove}
                  onPointerUp={editing ? undefined : (ev) => onRowUp(ev, t)}
                  onPointerCancel={endSwipe}
                  onClick={() => {
                    if (suppressClick.current) {
                      suppressClick.current = false;
                      return;
                    }
                    if (!editing) toggle(t);
                  }}
                  aria-pressed={on}
                  aria-label={`${on ? 'Arrêter' : 'Écouter'} ${t.title}, ${t.artist}`}
                >
                  <span className="pls-thumb">
                    {t.cover ? <img src={t.cover} alt="" loading="lazy" draggable={false} /> : <i />}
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
                    <span>
                      {tasteOf(taste, t.id) === 'like' && <em className="pls-liked">♥ </em>}
                      {t.artist} · {Math.round(t.bpm)} BPM
                    </span>
                  </span>
                </button>
                {editing ? (
                  q ? null : (
                    <button
                      className="pls-handle"
                      aria-label={`Déplacer ${t.title}`}
                      onPointerDown={(ev) => onHandleDown(ev, i)}
                      onPointerMove={onHandleMove}
                      onPointerUp={onHandleUp}
                      onPointerCancel={() => setDrag(null)}
                    >
                      <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" aria-hidden="true">
                        <path d="M4 8h16M4 12h16M4 16h16" />
                      </svg>
                    </button>
                  )
                ) : (
                  <button className="pls-more" aria-label={`Options pour ${t.title}`} onClick={() => setSheet({ kind: 'track', track: t })}>
                    <span className="pls-pace">{paceHint(t)}</span>
                    <IconMore />
                  </button>
                )}
              </div>
            </li>
          );
        })}
        {shown.length === 0 && <li className="pls-empty">Aucun titre ne correspond à « {query} ».</li>}
      </ol>

      {sheet && (
        <>
          <div className="pls-scrim" onClick={() => setSheet(null)} aria-hidden="true" />
          <div className="pls-sheet" role="dialog" aria-label={sheet.kind === 'track' ? sheet.track.title : mixName(mix)}>
            {sheet.kind === 'track' ? (
              <>
                <div className="pls-sheet-h">
                  {sheet.track.cover ? <img src={sheet.track.cover} alt="" /> : <i />}
                  <span>
                    <b>{sheet.track.title}</b>
                    <small>{sheet.track.artist}</small>
                  </span>
                </div>
                <button onClick={() => { toggle(sheet.track); setSheet(null); }}>
                  {playing === sheet.track.id ? "Arrêter l'extrait" : "Écouter l'extrait"}
                </button>
                <button onClick={() => { setTaste(vote(sheet.track, 'like')); setSheet(null); }}>
                  {tasteOf(taste, sheet.track.id) === 'like' ? 'Retirer le coup de cœur' : 'Coup de cœur'}
                </button>
                <button onClick={() => { setTaste(vote(sheet.track, 'skip')); setSheet(null); flash('Noté : moins de titres comme ça'); }}>
                  Moins de titres comme ça
                </button>
                <button className="danger" onClick={() => { remove(sheet.track); setSheet(null); }}>
                  Retirer de la playlist
                </button>
              </>
            ) : (
              <>
                <div className="pls-sheet-h">
                  <MixCover title={mix.title} color={mix.color} size={48} />
                  <span>
                    <b>{mixName(mix)}</b>
                    <small>{tracks.length} titres</small>
                  </span>
                </div>
                <button onClick={() => { setEditing(true); setQuery(null); setSheet(null); }}>Modifier la playlist</button>
                <button disabled={!isEdited(edit)} onClick={() => { setEdit(null); setSheet(null); flash('Playlist réinitialisée'); }}>
                  Réinitialiser l'ordre et les titres
                </button>
                <button onClick={() => { setSheet(null); void share(); }}>Partager</button>
                {mix.kind === 'saved' && (
                  <button className="danger" onClick={() => { deleteSavedMix(mix.id); clearMixEdit(mix.id, day); stop(); onBack(); }}>
                    Supprimer la playlist
                  </button>
                )}
              </>
            )}
            <button className="pls-sheet-x" onClick={() => setSheet(null)}>
              Fermer
            </button>
          </div>
        </>
      )}

      {toast && (
        <div className="pls-toast" role="status">
          <span>{toast.msg}</span>
          {toast.undo !== undefined && (
            <button
              onClick={() => {
                setEdit(toast.undo ?? null);
                setToast(null);
              }}
            >
              Annuler
            </button>
          )}
        </div>
      )}
    </div>
  );
}
