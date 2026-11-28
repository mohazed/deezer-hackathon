// Two-step session setup: workout first, then playlist and coach.
import { useEffect, useMemo, useRef, useState } from 'react';
import type { Track } from '../../engine';
import type { Coach, GymProgram, MusicPrefs, RunProgram, SessionConfig } from '../../session/types';
import { DEFAULT_RUN_PROGRAM, validRunProgram } from '../../session/runProgram';
import { MUSIC_OPTIONS, buildPlaylistSync, fmtMixDuration, loadCatalog, mixDuration, mixName, mixPool, parseMusicPrompt, type Mix } from '../../playlist';
import { DEFAULT_COACH_ID, closestCoach, coachLinesAvailable, loadCoaches, prepareCoach } from '../../coach';
import { GymSetup, primeGymAudio } from '../../gym';
import {
  CUSTOM_COACH,
  coachColor,
  coachInitials,
  normOptions,
  playlistName,
  toggle,
  NO_COACH,
  type CoachPrefs,
  type Option,
} from './logic';
import { playCoachLine, stopPreview } from './coachPreview';
import { RunProgramEditor } from './RunProgramEditor';
import { DeezerImport, mergePool, type ImportedInfo } from './DeezerImport';
import { deList, likedArtists, loadTaste } from '../../stats';
import { IconBack, IconCheck, IconGear, IconPlay } from './icons';
import { CadenceLogo, CadenceMark } from '../brand';
import { MixCover } from './MixCover';

export interface Session {
  config: SessionConfig;
  tracks: Track[];
  voiceUrl: string | null;
  coachName: string;
  playlistName: string;
}

/** Entry form state, kept by App so it survives a trip to the coach settings. */
export interface EntryDraft {
  prefs: MusicPrefs;
  reply: { q: string; a: string } | null;
  mode: 'run' | 'gym';
  runProgram: RunProgram;
  gym: GymProgram;
  /** Tracks added by hand (Deezer search) or from an imported Deezer playlist, put first in the pool. */
  extra?: Track[];
  imported?: ImportedInfo | null;
  /** Daily / Flow mix chosen on the home: the session plays exactly these tracks (plus cadence fills). */
  mix?: Mix | null;
}

export const DEFAULT_DRAFT: EntryDraft = {
  prefs: { genres: [], eras: [], moods: [] },
  reply: null,
  mode: 'run',
  runProgram: DEFAULT_RUN_PROGRAM,
  gym: { style: 'muscu', exercises: 4, setsPerExercise: 4, restBetweenSetsSec: 90, restBetweenExercisesSec: 180 },
  extra: [],
  imported: null,
  mix: null,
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
  const voiceCoach = prefs.coachId === NO_COACH
    ? undefined
    : preset ??
      (custom && promptText.trim() && coaches.length ? closestCoach(coaches, promptText) : undefined) ??
      coaches.find((c) => c.id === DEFAULT_COACH_ID) ??
      coaches[0];
  const edited = custom ? promptText.trim() : preset && promptText.trim() !== preset.prompt.trim() ? promptText.trim() : '';
  return { custom, preset, promptText, voiceCoach, edited };
}

/** Flat Deezer cover colours for the genre and era pickers (same family as the home's Flow tiles). */
const GENRE_COLORS: Record<string, string> = { 'rap-us': '#2F6BDF', 'rap-fr': '#0E9F74', rnb: '#E8418C', pop: '#F2752B', electro: '#5B4BE0', rock: '#C8323C' };
const ERA_COLORS: Record<string, string> = { '90s': '#8C52FF', '2000s': '#D9A300', '2010s': '#2F6BDF', '2020s': '#E8418C' };
const FALLBACK = ['#A238FF', '#2F6BDF', '#0E9F74', '#E8418C', '#F2752B'];

/** One cover per genre / era: the most energetic catalog track of it, each cover used once. */
export function pickerArt(catalog: Track[], genres: Option[], eras: Option[]) {
  const used = new Set<string>();
  const pick = (ok: (t: Track) => boolean) => {
    const t = catalog
      .filter((x) => x.cover && ok(x) && !used.has(x.cover))
      .sort((x, y) => (y.energy ?? 0) - (x.energy ?? 0))[0];
    if (t?.cover) used.add(t.cover);
    return t;
  };
  const out = { genres: {} as Record<string, Track | undefined>, eras: {} as Record<string, Track | undefined> };
  for (const g of genres) out.genres[g.id] = pick((t) => t.genre === g.id);
  for (const e of eras) out.eras[e.id] = pick((t) => t.era === e.id);
  return out;
}

/** A single horizontal row of Deezer covers; tap to tick, several at once (they get mixed). */
function CoverRow({
  title,
  opts,
  colors,
  art,
  value,
  onChange,
}: {
  title: string;
  opts: Option[];
  colors: Record<string, string>;
  art: Record<string, Track | undefined>;
  value: string[];
  onChange: (v: string[]) => void;
}) {
  if (opts.length === 0) return null;
  const n = opts.filter((o) => value.includes(o.id)).length;
  return (
    <section className="en-covers" aria-label={title}>
      <div className="en-covers-h">
        <h2>{title}</h2>
        {n > 0 && (
          <span>
            {n} choisi{n > 1 ? 's' : ''}
          </span>
        )}
      </div>
      <div className="en-covers-row">
        {opts.map((o, i) => {
          const on = value.includes(o.id);
          const t = art[o.id];
          return (
            <button key={o.id} className={`en-cover${on ? ' on' : ''}`} aria-pressed={on} onClick={() => onChange(toggle(value, o.id))}>
              <MixCover title={o.label} color={colors[o.id] ?? FALLBACK[i % FALLBACK.length]} img={t?.cover}>
                {on && (
                  <span className="en-cover-tick">
                    <IconCheck />
                  </span>
                )}
              </MixCover>
              <small>{t?.artist ?? ' '}</small>
            </button>
          );
        })}
      </div>
    </section>
  );
}

export function WorkoutSetup({
  draft,
  onDraft,
  onBack,
  onContinue,
}: {
  draft: EntryDraft;
  onDraft: (draft: EntryDraft) => void;
  onBack: () => void;
  onContinue: () => void;
}) {
  const { mode, gym, runProgram } = draft;
  const set = (patch: Partial<EntryDraft>) => onDraft({ ...draft, ...patch });

  return (
    <div className="en">
      <header className="en-top">
        <button className="en-icon" onClick={onBack} aria-label="Retour à l'accueil">
          <IconBack />
        </button>
        <CadenceLogo size={22} className="en-word" />
      </header>
      <h1 className="en-title">Ta séance</h1>

      <div className="en-rows">
        <div className="en-row en-row-seg">
          <div className="en-seg" role="radiogroup" aria-label="Type de séance">
            <button role="radio" aria-checked={mode === 'run'} onClick={() => set({ mode: 'run' })}>
              Course
            </button>
            <button role="radio" aria-checked={mode === 'gym'} onClick={() => set({ mode: 'gym' })}>
              Muscu / Hyrox
            </button>
          </div>
        </div>

        {mode === 'run' ? (
          <RunProgramEditor value={runProgram} onChange={(runProgram) => set({ runProgram })} />
        ) : (
          <section className="en-program" aria-labelledby="en-program-title">
            <h2 id="en-program-title">Ton programme</h2>
            <GymSetup value={gym} onChange={(gym) => onDraft({ ...draft, gym })} />
          </section>
        )}
      </div>

      <div className="en-cta">
        <button className="en-go" onClick={onContinue} disabled={mode === 'run' && !validRunProgram(runProgram)}>{draft.mix ? 'Choisir le coach' : 'Choisir la musique'}</button>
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
  const { prefs, reply, mode, gym, runProgram } = draft;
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
  const mix = draft.mix ?? null;
  const pool = useMemo(
    () => (mix ? mixPool(mix.tracks, catalog ?? []) : mergePool(extra, catalog ? buildPlaylistSync(prefs, catalog) : [])),
    [mix, extra, prefs, catalog],
  );
  const [taste] = useState(loadTaste);
  const tasteN = Object.keys(taste.likes).length + Object.keys(taste.skips).length;
  const favArtists = likedArtists(taste);

  useEffect(() => {
    loadCatalog().then(setCatalog, () => setCatalog([]));
  }, []);
  const art = useMemo(() => pickerArt(catalog ?? [], options.genres, options.eras), [catalog, options]);
  const picked = [...prefs.genres, ...prefs.eras, ...prefs.moods];
  const pickedArt = [...prefs.genres.map((g) => art.genres[g]), ...prefs.eras.map((e) => art.eras[e])].filter((t): t is Track => !!t?.cover);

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
  const cards = [
    { id: NO_COACH, name: 'Sans coach', tagline: 'Musique et bips de décompte', lang: undefined },
    ...coachCards(coaches, coachPrefs, voiceCoach),
  ];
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

  const selected = cards.find((c) => c.id === coachPrefs.coachId) ?? cards[0];

  const preview = async () => {
    if (!voiceCoach) return;
    setPreviewing('…');
    const text = await playCoachLine(voiceCoach.voiceUrl, voiceCoach.lang);
    setPreviewing(text ?? 'Voix indisponible');
  };

  // ---- mode

  // ---- go
  const [going, setGoing] = useState(false);
  const [err, setErr] = useState<string | null>(null);
  const go = async () => {
    if (going) return;
    setGoing(true);
    setErr(null);
    stopPreview();
    const baseId = custom ? (voiceCoach?.id ?? DEFAULT_COACH_ID) : coachPrefs.coachId;
    const noCoach = baseId === NO_COACH;
    let voiceUrl = noCoach ? null : (voiceCoach?.voiceUrl ?? '/voice.json');
    let generated = false;
    try {
      if (!noCoach) {
        const r = await prepareCoach(baseId, edited || undefined);
        if (r?.voiceUrl) voiceUrl = r.voiceUrl;
        generated = !!r?.generated;
      }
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
      runProgram: mode === 'run' ? runProgram : undefined,
      gym: mode === 'gym' ? gym : undefined,
      playlist: tracks.map((t) => t.id),
    };
    onStart({
      config,
      tracks,
      voiceUrl,
      coachName: noCoach ? 'Sans coach' : custom && generated ? 'Mon coach' : (voiceCoach?.name ?? 'Coach'),
      playlistName: mix ? mixName(mix) : (draft.imported?.name ?? playlistName(prefs, labels)),
    });
  };

  return (
    <div className="en">
      <header className="en-top">
        <button className="en-icon" onClick={onBack} aria-label="Retour à la séance">
          <IconBack />
        </button>
        <CadenceLogo size={22} className="en-word" />
        <button className="en-icon" onClick={onSettings} aria-label="Réglages des coachs">
          <IconGear />
        </button>
      </header>

      <h1 className="en-title">{mix ? 'Ta playlist' : 'Quelle musique pour ta playlist ?'}</h1>

      {mix ? (
        <section className="en-music" aria-label="Musique">
          <div className="en-mix">
            <span className="en-mix-c" style={{ background: mix.color }}>
              {mix.cover && <img src={mix.cover} alt="" />}
            </span>
            <span className="en-mix-m">
              <b>{mixName(mix)}</b>
              <span>
                {mix.tracks.length} titres · {fmtMixDuration(mixDuration(mix.tracks))} · {mix.artists}
              </span>
            </span>
            <button className="en-mini" onClick={() => set({ mix: null })}>
              Changer
            </button>
          </div>
          <p className="en-adapt">
            <span className="en-adapt-b">Adaptative</span>
            <span>
              Cadence pioche dans ce mix le titre au BPM de ta foulée
              {pool.length > mix.tracks.length
                ? ` (+${pool.length - mix.tracks.length} titre${pool.length - mix.tracks.length > 1 ? 's' : ''} du même genre pour couvrir toutes les allures)`
                : ''}
              .
            </span>
          </p>
        </section>
      ) : (
        <section className="en-music" aria-label="Musique">
          <div className="en-bot">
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
          <CoverRow
            title="Genres"
            opts={options.genres}
            colors={GENRE_COLORS}
            art={art.genres}
            value={prefs.genres}
            onChange={(genres) => set({ prefs: { ...prefs, genres } })}
          />
          <CoverRow
            title="Époques"
            opts={options.eras}
            colors={ERA_COLORS}
            art={art.eras}
            value={prefs.eras}
            onChange={(eras) => set({ prefs: { ...prefs, eras } })}
          />
          <details className="en-music-details">
            <summary>Importer des titres ou voir la playlist · {catalog === null ? '…' : `${pool.length} titres`}</summary>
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
          </details>
        </section>
      )}

      {!mix && (
        <div className="en-mixbar" role="status">
          <span className="en-mixbar-c" aria-hidden="true">
            {pickedArt.slice(0, 4).map((t) => (
              <img key={t.id} src={t.cover} alt="" />
            ))}
            {pickedArt.length === 0 && <CadenceMark size={30} tile={false} />}
          </span>
          <span className="en-mixbar-m">
            <b>{picked.length ? `Ton mix : ${picked.map((id) => labels[id] ?? id).join(' + ')}` : 'Ton mix : le mix du moment'}</b>
            <small>{catalog === null ? 'Chargement…' : `${pool.length} titres, se cale sur ta foulée`}</small>
          </span>
          {picked.length > 0 && (
            <button className="en-mixbar-x" onClick={() => set({ prefs: { ...prefs, genres: [], eras: [], moods: [] }, reply: null })}>
              Effacer
            </button>
          )}
        </div>
      )}

      <section className="en-coach" aria-label="Coach">
        <div className="en-covers-h">
          <h2>Ton coach</h2>
          <span>{selected?.name}</span>
        </div>
        <div className="en-coach-row" role="radiogroup" aria-label="Coachs">
          {cards.map((c) => {
            const on = c.id === coachPrefs.coachId;
            return (
              <button key={c.id} role="radio" aria-checked={on} className={`en-coach-i${on ? ' on' : ''}`} onClick={() => select(c.id)}>
                <span className="en-coach-av" style={{ background: coachColor(c.id) }} aria-hidden="true">
                  {coachInitials(c.id, c.name)}
                </span>
                <span>{c.name.replace(/^(Le|La) /, '')}</span>
              </button>
            );
          })}
        </div>
        <div className="en-voice">
          {coachPrefs.coachId !== NO_COACH && (
            <button className="en-listen" onClick={() => void preview()} disabled={!voiceCoach}>
              <span className="en-listen-i">
                <IconPlay size={12} />
              </span>
              Écouter sa voix
            </button>
          )}
          <span className="en-coach-t">{selected?.tagline}</span>
        </div>
        {(previewing || offlineNote) && (
          <p className="en-quote" role="status">
            {previewing ? `« ${previewing} »` : offlineNote}
          </p>
        )}
      </section>

      <div className="en-cta">
        {err && <p className="en-err" role="status">{err}</p>}
        <button
          className="en-go"
          onClick={() => {
            if (mode === 'gym') primeGymAudio();
            void go();
          }}
          disabled={going || !catalog || chatBusy}
        >
          {going ? 'Préparation de la séance…' : 'Lancer la séance'}
        </button>
      </div>
    </div>
  );
}
