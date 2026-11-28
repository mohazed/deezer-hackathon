// Entry screen (design/FinalEntry.dc.html): coach carousel, compact Musique row (sheet with the chatbot,
// chips and playlist), mode Run / Muscu-Hyrox with the run goal inline or the gym program in a sheet.
// Coach personality editing lives in CoachSettings; the saved prompt comes in through `coachPrefs`.
import { useEffect, useMemo, useRef, useState } from 'react';
import type { Track } from '../../engine';
import type { Coach, GymProgram, MusicPrefs, RunGoal, SessionConfig } from '../../session/types';
import { MUSIC_OPTIONS, buildPlaylist, loadCatalog, parseMusicPrompt } from '../../playlist';
import { DEFAULT_COACH_ID, closestCoach, coachLinesAvailable, loadCoaches, prepareCoach } from '../../coach';
import { GymSetup, estimateDurationSec, primeGymAudio, resolvePlan } from '../../gym';
import {
  CUSTOM_COACH,
  coachColor,
  coachInitials,
  fmtMinPerKm,
  musicSummary,
  normOptions,
  playlistName,
  snapIndex,
  targetPaceMinPerKm,
  toggle,
  type CoachPrefs,
  type Option,
} from './logic';
import { playCoachLine, stopPreview } from './coachPreview';
import { DeezerImport, mergePool, type ImportedInfo } from './DeezerImport';
import { deList, likedArtists, loadTaste } from '../../stats';
import { IconBack, IconCheck, IconChevron, IconClose, IconDumbbell, IconGear, IconMusic, IconPlay, IconTarget } from './icons';

export interface Session {
  config: SessionConfig;
  tracks: Track[];
  voiceUrl: string;
  coachName: string;
  playlistName: string;
}

/** Entry form state, kept by App so it survives a trip to the coach settings. */
export interface EntryDraft {
  prefs: MusicPrefs;
  reply: { q: string; a: string } | null;
  mode: 'run' | 'gym';
  withGoal: boolean;
  goal: RunGoal;
  gym: GymProgram;
  /** Tracks added by hand (Deezer search) or from an imported Deezer playlist, put first in the pool. */
  extra?: Track[];
  imported?: ImportedInfo | null;
}

export const DEFAULT_DRAFT: EntryDraft = {
  prefs: { genres: [], eras: [], moods: [] },
  reply: null,
  mode: 'run',
  withGoal: true,
  goal: { distanceKm: 10, targetMin: 50 },
  gym: { style: 'muscu', exercises: 4, setsPerExercise: 4, restBetweenSetsSec: 90, restBetweenExercisesSec: 180 },
  extra: [],
  imported: null,
};

const EXAMPLES = ['R&B hip-hop années 2000', 'Rap US qui motive', 'Classiques 90s pour me détendre'];

/** A coach card in the carousel (presets + the user's own coach once written). */
export interface CoachCard {
  id: string;
  name: string;
  tagline: string;
  lang: 'en' | 'fr';
}

export function coachCards(coaches: Coach[], prefs: CoachPrefs, voiceOf?: Coach): CoachCard[] {
  const cards: CoachCard[] = coaches.map((c) => ({ id: c.id, name: c.name, tagline: c.tagline, lang: c.lang }));
  const own = prefs.prompts[CUSTOM_COACH]?.trim();
  if (own) {
    cards.push({
      id: CUSTOM_COACH,
      name: 'Mon coach',
      tagline: own.length > 70 ? `${own.slice(0, 68)}…` : own,
      lang: voiceOf?.lang ?? 'fr',
    });
  }
  return cards;
}

/** Voice + edited prompt for the selected coach (custom coach: closest preset lends its voice). */
export function resolveCoach(coaches: Coach[], prefs: CoachPrefs) {
  const custom = prefs.coachId === CUSTOM_COACH;
  const preset = coaches.find((c) => c.id === prefs.coachId);
  const promptText = prefs.prompts[prefs.coachId] ?? preset?.prompt ?? '';
  const voiceCoach =
    preset ??
    (custom && promptText.trim() && coaches.length ? closestCoach(coaches, promptText) : undefined) ??
    coaches.find((c) => c.id === DEFAULT_COACH_ID) ??
    coaches[0];
  const edited = custom ? promptText.trim() : preset && promptText.trim() !== preset.prompt.trim() ? promptText.trim() : '';
  return { custom, preset, promptText, voiceCoach, edited };
}

function Chips({ title, opts, value, onChange }: { title: string; opts: Option[]; value: string[]; onChange: (v: string[]) => void }) {
  if (opts.length === 0) return null;
  return (
    <div className="en-chipset">
      <span className="en-chip-lbl">{title}</span>
      <div className="en-chips">
        {opts.map((o) => (
          <button key={o.id} className="en-chip" aria-pressed={value.includes(o.id)} onClick={() => onChange(toggle(value, o.id))}>
            {o.label}
          </button>
        ))}
      </div>
    </div>
  );
}

function Sheet({ title, onClose, children }: { title: string; onClose: () => void; children: React.ReactNode }) {
  useEffect(() => {
    const k = (e: KeyboardEvent) => e.key === 'Escape' && onClose();
    window.addEventListener('keydown', k);
    return () => window.removeEventListener('keydown', k);
  }, [onClose]);
  return (
    <div className="en-sheet-wrap" role="dialog" aria-modal="true" aria-label={title}>
      <div className="en-sheet-bg" onClick={onClose} />
      <div className="en-sheet">
        <div className="en-sheet-grip" aria-hidden="true" />
        <div className="en-sheet-h">
          <b>{title}</b>
          <button className="en-icon" onClick={onClose} aria-label="Fermer">
            <IconClose />
          </button>
        </div>
        <div className="en-sheet-body">{children}</div>
        <button className="pill-w en-sheet-ok" onClick={onClose}>
          Valider
        </button>
      </div>
    </div>
  );
}

export function Entry({
  draft,
  onDraft,
  coachPrefs,
  onCoachPrefs,
  onBack,
  onSettings,
  onStart,
}: {
  draft: EntryDraft;
  onDraft: (d: EntryDraft) => void;
  coachPrefs: CoachPrefs;
  onCoachPrefs: (p: CoachPrefs) => void;
  onBack: () => void;
  onSettings: () => void;
  onStart: (s: Session) => void;
}) {
  const { prefs, reply, mode, withGoal, goal, gym } = draft;
  const extra = useMemo(() => draft.extra ?? [], [draft.extra]);
  const set = (patch: Partial<EntryDraft>) => onDraft({ ...draft, ...patch });
  const draftRef = useRef(draft);
  draftRef.current = draft;

  // ---- music
  const options = useMemo(() => {
    const raw = MUSIC_OPTIONS as unknown as Record<'genres' | 'eras' | 'moods', unknown>;
    return { genres: normOptions(raw.genres), eras: normOptions(raw.eras), moods: normOptions(raw.moods) };
  }, []);
  const labels = useMemo(() => {
    const m: Record<string, string> = {};
    for (const o of [...options.genres, ...options.eras, ...options.moods]) m[o.id] = o.label;
    return m;
  }, [options]);
  const [chat, setChat] = useState('');
  const [chatBusy, setChatBusy] = useState(false);
  const [catalog, setCatalog] = useState<Track[] | null>(null);
  const [playlist, setPlaylist] = useState<Track[]>([]);
  const [sheet, setSheet] = useState<'music' | 'gym' | null>(null);
  const seq = useRef(0);
  const pool = useMemo(() => mergePool(extra, playlist), [extra, playlist]);
  const [taste] = useState(loadTaste);
  const tasteN = Object.keys(taste.likes).length + Object.keys(taste.skips).length;
  const favArtists = likedArtists(taste);

  useEffect(() => {
    loadCatalog().then(setCatalog, () => setCatalog([]));
  }, []);
  useEffect(() => {
    if (!catalog) return;
    const n = ++seq.current;
    buildPlaylist(prefs, catalog).then(
      (p: Track[]) => n === seq.current && setPlaylist(p),
      () => n === seq.current && setPlaylist(catalog),
    );
  }, [prefs, catalog]);

  const ask = async (text: string) => {
    const q = text.trim();
    if (!q || chatBusy) return;
    setChatBusy(true);
    try {
      const p = await parseMusicPrompt(q);
      const next: MusicPrefs = { prompt: q, genres: p.genres ?? [], eras: p.eras ?? [], moods: p.moods ?? [] };
      const picked = [...next.genres, ...next.eras, ...next.moods].map((id) => labels[id] ?? id);
      onDraft({
        ...draftRef.current,
        prefs: next,
        reply: {
          q,
          a: picked.length
            ? `C'est noté : ${picked.join(' · ')}. Ta playlist est prête, ajuste avec les boutons.`
            : "Je n'ai pas tout compris, je te propose un mix rap US. Ajuste avec les boutons.",
        },
      });
      setChat('');
    } catch {
      onDraft({ ...draftRef.current, reply: { q, a: "Je n'ai pas pu analyser ça, choisis avec les boutons." } });
    } finally {
      setChatBusy(false);
    }
  };

  // ---- coach
  const [coaches, setCoaches] = useState<Coach[]>([]);
  const [previewing, setPreviewing] = useState<string | null>(null);
  const [llmReady, setLlmReady] = useState<boolean | null>(null);
  useEffect(() => {
    loadCoaches().then(setCoaches, () => setCoaches([]));
    coachLinesAvailable().then(setLlmReady, () => setLlmReady(false));
    return () => stopPreview();
  }, []);
  const { custom, voiceCoach, edited } = resolveCoach(coaches, coachPrefs);
  const cards = coachCards(coaches, coachPrefs, voiceCoach);
  const selIdx = Math.max(
    0,
    cards.findIndex((c) => c.id === coachPrefs.coachId),
  );
  const offlineNote =
    edited && llmReady === false && voiceCoach
      ? custom
        ? `Hors ligne : ton coach prend la voix de « ${voiceCoach.name} ».`
        : `Hors ligne : ${voiceCoach.name} garde ses répliques d'origine.`
      : null;

  const prefsRef = useRef(coachPrefs);
  prefsRef.current = coachPrefs;
  const select = (id: string) => {
    if (id === prefsRef.current.coachId) return;
    stopPreview();
    setPreviewing(null);
    onCoachPrefs({ ...prefsRef.current, coachId: id });
  };

  // carousel: snapped card = selected coach
  const rail = useRef<HTMLDivElement>(null);
  const settle = useRef<number | undefined>(undefined);
  const step = () => {
    const el = rail.current?.firstElementChild as HTMLElement | null;
    return el ? el.offsetWidth + 12 : 242;
  };
  const scrolledFor = useRef(0);
  useEffect(() => {
    // Initial position (and when the card list arrives): show the selected coach without animation.
    if (!rail.current || cards.length === 0 || scrolledFor.current === cards.length) return;
    scrolledFor.current = cards.length;
    rail.current.scrollTo({ left: selIdx * step(), behavior: 'auto' });
  });
  const onRailScroll = () => {
    window.clearTimeout(settle.current);
    settle.current = window.setTimeout(() => {
      if (!rail.current) return;
      const i = snapIndex(rail.current.scrollLeft, step(), cards.length);
      if (cards[i]) select(cards[i].id);
    }, 140);
  };
  useEffect(() => () => window.clearTimeout(settle.current), []);
  const tapCard = (i: number) => {
    select(cards[i].id);
    rail.current?.scrollTo({ left: i * step(), behavior: 'smooth' });
  };

  const preview = async () => {
    if (!voiceCoach) return;
    setPreviewing('…');
    const text = await playCoachLine(voiceCoach.voiceUrl, voiceCoach.lang);
    setPreviewing(text ?? 'Voix indisponible');
  };

  // ---- mode
  const pace = targetPaceMinPerKm(goal);

  // ---- go
  const [going, setGoing] = useState(false);
  const [err, setErr] = useState<string | null>(null);
  const go = async () => {
    if (going) return;
    setGoing(true);
    setErr(null);
    stopPreview();
    const baseId = custom ? (voiceCoach?.id ?? DEFAULT_COACH_ID) : coachPrefs.coachId;
    let voiceUrl = voiceCoach?.voiceUrl ?? '/voice.json';
    let generated = false;
    try {
      const r = await prepareCoach(baseId, edited || undefined);
      if (r?.voiceUrl) voiceUrl = r.voiceUrl;
      generated = !!r?.generated;
    } catch {
      // offline: keep the preset voice
    }
    const tracks = pool.length ? pool : (catalog ?? []);
    if (tracks.length === 0) {
      setErr('Aucun morceau chargé.');
      setGoing(false);
      return;
    }
    const config: SessionConfig = {
      music: prefs,
      coachId: baseId,
      coachPrompt: generated ? edited : undefined,
      mode,
      run: mode === 'run' ? (withGoal && pace !== null ? goal : null) : undefined,
      gym: mode === 'gym' ? gym : undefined,
      playlist: tracks.map((t) => t.id),
    };
    onStart({
      config,
      tracks,
      voiceUrl,
      coachName: custom && generated ? 'Mon coach' : (voiceCoach?.name ?? 'Coach'),
      playlistName: draft.imported?.name ?? playlistName(prefs, labels),
    });
  };

  return (
    <div className="en">
      <header className="en-top">
        <button className="en-icon" onClick={onBack} aria-label="Retour à l'accueil">
          <IconBack />
        </button>
        <span className="en-word">Foulée</span>
        <button className="en-icon" onClick={onSettings} aria-label="Réglages des coachs">
          <IconGear />
        </button>
      </header>

      <h1 className="en-title">Qui te coache aujourd'hui ?</h1>

      <div className="en-rail" ref={rail} onScroll={onRailScroll} role="listbox" aria-label="Coachs">
        {cards.map((c, i) => {
          const on = c.id === coachPrefs.coachId;
          return (
            <button
              key={c.id}
              role="option"
              aria-selected={on}
              className={`en-card${on ? ' on' : ''}`}
              style={{ background: coachColor(c.id) }}
              onClick={() => tapCard(i)}
            >
              <span className="en-card-top">
                <span className="en-badge">{c.lang.toUpperCase()}</span>
                {on && (
                  <span className="en-tick">
                    <IconCheck />
                  </span>
                )}
              </span>
              <span className="en-avatar">{coachInitials(c.id, c.name)}</span>
              <span className="en-card-b">
                <span className="en-card-n">{c.name}</span>
                <span className="en-card-t">{c.tagline}</span>
              </span>
            </button>
          );
        })}
        {cards.length === 0 && <div className="en-card ph" aria-hidden="true" />}
      </div>

      <div className="en-voice">
        <button className="en-listen" onClick={() => void preview()} disabled={!voiceCoach}>
          <span className="en-listen-i">
            <IconPlay size={12} />
          </span>
          Écouter sa voix
        </button>
        {cards.length > 0 && (
          <div className="en-dots" aria-label={`Coach ${selIdx + 1} sur ${cards.length}`}>
            {cards.map((c, i) => (
              <i key={c.id} className={i === selIdx ? 'on' : undefined} />
            ))}
            <span>
              {selIdx + 1}/{cards.length}
            </span>
          </div>
        )}
      </div>
      {(previewing || offlineNote) && (
        <p className="en-quote" role="status">
          {previewing ? `« ${previewing} »` : offlineNote}
        </p>
      )}

      <div className="en-rows">
        <button className="en-row" onClick={() => setSheet('music')}>
          <span className="en-row-i">
            <IconMusic />
          </span>
          <span className="en-row-m">
            <b>Musique</b>
            <span>
              {musicSummary(prefs, labels)} · {catalog === null ? '…' : `${pool.length} titres`}
            </span>
          </span>
          <span className="en-row-c">
            <IconChevron />
          </span>
        </button>

        <div className="en-row">
          <span className="en-row-i">
            <IconDumbbell />
          </span>
          <div className="en-seg" role="radiogroup" aria-label="Type de séance">
            <button role="radio" aria-checked={mode === 'run'} onClick={() => set({ mode: 'run' })}>
              Run
            </button>
            <button role="radio" aria-checked={mode === 'gym'} onClick={() => set({ mode: 'gym' })}>
              Muscu / Hyrox
            </button>
          </div>
        </div>

        {mode === 'run' ? (
          <div className="en-row en-goal">
            <span className="en-row-i">
              <IconTarget />
            </span>
            {withGoal ? (
              <div className="en-goal-m">
                <div className="en-goal-in">
                  <label>
                    <input
                      type="number"
                      inputMode="decimal"
                      min={1}
                      max={100}
                      step={0.5}
                      value={goal.distanceKm}
                      onChange={(e) => set({ goal: { ...goal, distanceKm: Number(e.target.value) } })}
                      aria-label="Distance en km"
                    />
                    km
                  </label>
                  <label>
                    <input
                      type="number"
                      inputMode="numeric"
                      min={5}
                      max={600}
                      step={1}
                      value={goal.targetMin}
                      onChange={(e) => set({ goal: { ...goal, targetMin: Number(e.target.value) } })}
                      aria-label="Temps visé en minutes"
                    />
                    min
                  </label>
                  <span className="en-pace">{pace !== null ? `${fmtMinPerKm(pace)} /km` : '–'}</span>
                </div>
                <span className="en-goal-s">Calibrage de ta foulée les 3 premières minutes.</span>
              </div>
            ) : (
              <span className="en-row-m">
                <b>Course libre</b>
                <span>La musique suit ton rythme du moment</span>
              </span>
            )}
            <button className="en-mini" onClick={() => set({ withGoal: !withGoal })}>
              {withGoal ? 'Libre' : 'Objectif'}
            </button>
          </div>
        ) : (
          <button className="en-row" onClick={() => setSheet('gym')}>
            <span className="en-row-i">
              <IconTarget />
            </span>
            <span className="en-row-m">
              <b>{gym.name || `Programme ${gym.style === 'hyrox' ? 'Hyrox' : 'muscu'}`}</b>
              <span>
                {gym.exercises} exos × {gym.setsPerExercise} séries · ≈ {Math.max(1, Math.round(estimateDurationSec(resolvePlan(gym)) / 60))} min
              </span>
            </span>
            <span className="en-row-c">
              <IconChevron />
            </span>
          </button>
        )}
      </div>

      <div className="en-cta">
        {err && <p className="en-err">{err}</p>}
        <button className="en-go" onClick={() => {
            if (mode === 'gym') primeGymAudio(); // unlock audio inside the tap, before the async coach prep
            void go();
          }} disabled={going || !catalog}>
          {going ? 'Ton coach se prépare…' : 'Lancer la séance'}
        </button>
      </div>

      {sheet === 'music' && (
        <Sheet title="Ta musique" onClose={() => setSheet(null)}>
          <div className="en-bot">
            <div className="en-bubble bot">Dis-moi ce que tu veux écouter.</div>
            {reply && (
              <>
                <div className="en-bubble me">{reply.q}</div>
                <div className="en-bubble bot">{reply.a}</div>
              </>
            )}
            <form
              className="en-ask"
              onSubmit={(e) => {
                e.preventDefault();
                void ask(chat);
              }}
            >
              <input value={chat} onChange={(e) => setChat(e.target.value)} placeholder="ex. R&B hip-hop années 2000" aria-label="Dis-moi ce que tu veux écouter" />
              <button className="en-send" disabled={chatBusy || !chat.trim()}>
                {chatBusy ? '…' : 'Envoyer'}
              </button>
            </form>
            {!reply && (
              <div className="en-examples">
                {EXAMPLES.map((x) => (
                  <button key={x} onClick={() => void ask(x)}>
                    {x}
                  </button>
                ))}
              </div>
            )}
          </div>
          <Chips title="Genres" opts={options.genres} value={prefs.genres} onChange={(genres) => set({ prefs: { ...prefs, genres } })} />
          <Chips title="Époques" opts={options.eras} value={prefs.eras} onChange={(eras) => set({ prefs: { ...prefs, eras } })} />
          <Chips title="Ambiance" opts={options.moods} value={prefs.moods} onChange={(moods) => set({ prefs: { ...prefs, moods } })} />
          <DeezerImport
            extra={extra}
            imported={draft.imported ?? null}
            onAdd={(ts) => onDraft({ ...draftRef.current, extra: mergePool(draftRef.current.extra ?? [], ts) })}
            onImported={(info, ts) =>
              onDraft({ ...draftRef.current, imported: info, extra: mergePool(ts, draftRef.current.extra ?? []) })
            }
          />
          <div className="en-pl">
            <div className="en-pl-h">
              <b>{draft.imported ? draft.imported.name : playlistName(prefs, labels)}</b>
              <span>{pool.length} morceaux</span>
            </div>
            <p className="en-adapt">
              <span className="en-adapt-b">Adaptative</span>
              <span>
                Générée pour toi : elle se cale sur ton allure en direct
                {mode === 'run' && withGoal && pace !== null ? ` et sur ta cadence cible (${fmtMinPerKm(pace)} /km)` : ''}
                {tasteN ? `, et apprend de tes ${tasteN} vote${tasteN > 1 ? 's' : ''}${favArtists.length ? ` (plus ${deList(favArtists, ', ')})` : ''}` : ', et apprend de tes J\'aime / Moins de ça'}.
              </span>
            </p>
            <ul>
              {pool.slice(0, 8).map((t) => (
                <li key={t.id}>
                  {t.cover ? <img src={t.cover} alt="" /> : <i />}
                  <span className="en-pl-m">
                    <b>{t.title}</b>
                    <span>{t.artist}</span>
                  </span>
                  {extra.some((x) => x.id === t.id) ? (
                    <span className="en-pl-x">Deezer</span>
                  ) : (
                    <span className="en-pl-b">{Math.round(t.bpm)} BPM</span>
                  )}
                </li>
              ))}
            </ul>
            {extra.length > 0 && (
              <button className="en-mini" onClick={() => onDraft({ ...draftRef.current, extra: [], imported: null })}>
                Retirer les titres ajoutés
              </button>
            )}
            {catalog === null && <p className="en-muted">Chargement du catalogue…</p>}
          </div>
        </Sheet>
      )}
      {sheet === 'gym' && (
        <Sheet title="Ton programme" onClose={() => setSheet(null)}>
          <GymSetup value={gym} onChange={(g) => onDraft({ ...draftRef.current, gym: g })} />
        </Sheet>
      )}
    </div>
  );
}
