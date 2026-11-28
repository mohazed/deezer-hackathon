// Presentational pages of the gym stories view (design/Story1..5.dc.html). No state, no audio.
import { type ReactNode, useRef } from 'react';
import type { Track } from '../../engine/types';
import type { GymProgram } from '../../session/types';
import { Cover } from '../../ui/parts';
import { type GymState, elapsedSec, exerciseAt, remainingSec, sessionSec, setsOf } from '../machine';
import { exerciseSummary, setLabel, totalPlanSets } from '../plan';
import { STORY_PAGES, type StoryPage } from './pages';
import { exAlbum, exColor } from '../colors';
import { CadenceMark } from '../../ui/brand';

export function mmss(sec: number): string {
  const s = Math.max(0, Math.floor(sec));
  return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`;
}

export interface CoachLook {
  name: string;
  color: string;
  avatar: string;
}

export interface StoryModel {
  s: GymState;
  now: number;
  program: GymProgram;
  hyrox: boolean;
  names: string[];
  track: Track | null;
  /** Line the coach is saying right now, else null. */
  line: string | null;
  /** Last line said (shown on page 5 when browsed to while the coach is quiet). */
  lastLine: string | null;
  coach: CoachLook;
}

const ex = (m: StoryModel) => Math.min(m.s.exercise, m.names.length - 1);
const setWord = (m: StoryModel) => (m.hyrox ? 'round' : 'série');
const setsWord = (m: StoryModel) => (m.hyrox ? 'rounds' : 'séries');

function restDuration(m: StoryModel): number {
  const { s } = m;
  if (s.durationSec != null && (s.phase === 'rest' || s.phase === 'countdown')) return s.durationSec;
  if (s.restKind === 'exercise') return exerciseAt(s, s.exercise - 1).restAfterExerciseSec;
  if (s.restKind === 'set') return exerciseAt(s).restAfterSetSec;
  const cur = exerciseAt(s);
  return s.set >= cur.sets - 1 ? cur.restAfterExerciseSec : cur.restAfterSetSec;
}

/** "Squat · 5 × 80 kg" for the exercise at i, or null past the end. */
function preview(s: GymState, i: number): string | null {
  if (i >= s.plan.length) return null;
  const e = s.plan[i];
  return `${e.name} · ${setLabel(e)}`;
}

/* ---------- Icons ---------- */

const CloseIcon = () => (
  <svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" aria-hidden="true">
    <path d="M6 6l12 12M18 6L6 18" />
  </svg>
);
const PauseIcon = () => (
  <svg width="22" height="22" viewBox="0 0 24 24" fill="#fff" aria-hidden="true">
    <rect x="6" y="5" width="4" height="14" rx="1" />
    <rect x="14" y="5" width="4" height="14" rx="1" />
  </svg>
);
const CheckIcon = () => (
  <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="3" aria-hidden="true">
    <path d="M5 12l5 5 9-10" />
  </svg>
);

/* ---------- Cadence identity (variant 2): one colour per exercise, sets as steps ---------- */

const cap = (w: string) => w.charAt(0).toUpperCase() + w.slice(1);

/** The exercise's album cover (one famous album per exercise). */
function ExTag({ i }: { i: number }) {
  return (
    <span className="gst-tag" style={{ background: exColor(i) }} aria-hidden="true">
      <img src={exAlbum(i).cover} alt="" loading="lazy" />
    </span>
  );
}

/** The exercise at i as a card: tag, name, line, and one step per set (done white, current in its colour). */
function ExCard({ m, i, line }: { m: StoryModel; i: number; line: string }) {
  const { s } = m;
  const e = exerciseAt(s, i);
  const done = Math.min(e.sets, s.doneByExercise[i] ?? 0);
  const current = i === s.exercise && s.phase !== 'done' ? Math.min(s.set, e.sets - 1) : -1;
  return (
    <div className="gst-card" style={{ ['--ex' as string]: exColor(i) }}>
      <div className="gst-card-r">
        <ExTag i={i} />
        <span className="gst-card-m">
          <b>{e.name}</b>
          <small>{line}</small>
        </span>
      </div>
      {e.sets > 1 && (
        <div className="gst-steps" aria-hidden="true">
          {Array.from({ length: e.sets }, (_, k) => (
            <i key={k} className={k < done ? 'done' : k === current ? 'now' : ''} />
          ))}
        </div>
      )}
    </div>
  );
}

/* ---------- Chrome ---------- */

export function StoryBars({ page }: { page: StoryPage }) {
  return (
    <div className="gst-bars" aria-label={`Page ${page} sur ${STORY_PAGES}`}>
      {Array.from({ length: STORY_PAGES }, (_, i) => (
        <div key={i} className={`gst-bar${i < page ? ' on' : ''}`} />
      ))}
    </div>
  );
}

export function StoryHeader(props: {
  label: string;
  coach: CoachLook | null;
  onExit(): void;
  onLongPress(): void;
}) {
  const timer = useRef<number | undefined>(undefined);
  const down = () => {
    window.clearTimeout(timer.current);
    timer.current = window.setTimeout(props.onLongPress, 700);
  };
  const up = () => window.clearTimeout(timer.current);
  return (
    <div className="gst-head">
      <div className="gst-head-id" onPointerDown={down} onPointerUp={up} onPointerLeave={up} onPointerCancel={up}>
        {props.coach && (
          <div className="gst-avatar" style={{ background: props.coach.color }} aria-hidden="true">
            {props.coach.avatar}
          </div>
        )}
        <span className="gst-head-label">{props.label}</span>
      </div>
      <button type="button" className="gst-close" aria-label="Quitter la séance" onClick={props.onExit}>
        <CloseIcon />
      </button>
    </div>
  );
}

export function headerLabel(page: StoryPage, m: StoryModel): string {
  const { s, program, hyrox } = m;
  const name = m.names[ex(m)];
  const title = program.name ?? (hyrox ? 'Hyrox' : 'Muscu');
  if (s.phase === 'done') return `${title} · terminé`;
  if (s.phase === 'paused') return `${name} · en pause`;
  switch (page) {
    case 1:
      return `${title} · ${s.plan[ex(m)]?.kind === 'run' ? 'Course' : hyrox ? 'Station' : 'Exercice'} ${ex(m) + 1}/${s.plan.length}`;
    case 2:
      return s.phase === 'set' ? `${name} · ${hyrox ? 'Round' : 'Série'} en cours` : `${name} · ${hyrox ? 'Round' : 'Série'} à venir`;
    case 3:
      if (s.phase === 'rest' || s.phase === 'overtime') {
        return s.restKind === 'exercise'
          ? `Repos · ${hyrox ? 'prochaine station' : 'prochain exercice'}`
          : `${name} · Repos après la ${setWord(m)} ${s.set}`;
      }
      return `${name} · Prochain repos`;
    case 4:
      return `${name} · ${hyrox ? 'Round' : 'Série'} ${s.set + 1}/${setsOf(s)} arrive`;
    case 5:
      return 'Ton coach te parle';
  }
}

/* ---------- Pages ---------- */

export function PageExercise({ m }: { m: StoryModel }) {
  const { s, program } = m;
  const cur = ex(m);
  const done = s.phase === 'done';
  const e = exerciseAt(s, cur);
  // Long programs: show a window of 6 around the current exercise.
  const from = Math.max(0, Math.min(cur - 1, m.names.length - 6));
  const list = s.plan.slice(from, from + 6);
  const next = preview(s, cur + 1);
  return (
    <>
      <div className="gst-p1-intro">
        {done ? (
          <>
            <span className="gst-kicker">Séance terminée</span>
            <span className="gst-p1-name">Bravo !</span>
            <span className="gst-p1-meta">
              {s.completedSets} {setsWord(m)} sur {totalPlanSets(s.plan)} · {mmss(sessionSec(s, m.now))}
            </span>
          </>
        ) : (
          <>
            <span className="gst-kicker">
              <ExTag i={cur} />
              {e.kind === 'run' ? 'Course' : m.hyrox ? 'Station' : 'Exercice'} {cur + 1} sur {s.plan.length}
              {program.name ? ` · ${program.name}` : ''}
            </span>
            <span className={`gst-p1-name${e.name.length > 16 ? ' long' : ''}`}>{e.name}</span>
            <span className="gst-p1-meta">
              {exerciseSummary(e)}
              {e.sets > 1 ? ` · repos ${mmss(e.restAfterSetSec)}` : ''}
            </span>
            {e.notes && <span className="gst-p1-note">{e.notes}</span>}
            {next && <span className="gst-p1-next">Ensuite · {next}</span>}
          </>
        )}
      </div>
      <div className="gst-list">
        {list.map((it, j) => {
          const i = from + j;
          const doneSets = s.doneByExercise[i] ?? 0;
          const state = done || doneSets >= it.sets || i < cur ? 'done' : i === cur ? 'current' : 'next';
          return (
            <div key={it.id} className={`gst-item ${state}`}>
              <span className="gst-dot" style={{ ['--ex' as string]: exColor(i) }}>{state === 'done' ? <CheckIcon /> : <img src={exAlbum(i).cover} alt="" loading="lazy" />}</span>
              <span className="gst-item-name">{it.name}</span>
              <span className="gst-item-meta">
                {state === 'current' && it.sets > 1 ? `${doneSets}/${it.sets} · ` : ''}
                {it.sets > 1 && state !== 'current' ? `${it.sets} × ` : ''}
                {setLabel(it)}
              </span>
            </div>
          );
        })}
      </div>
    </>
  );
}

export function PageSet({ m }: { m: StoryModel }) {
  const { s, track } = m;
  const live = s.phase === 'set';
  const e = exerciseAt(s);
  const rem = live ? remainingSec(s, m.now) : null;
  const next = s.set + 1 < e.sets ? null : preview(s, s.exercise + 1);
  return (
    <>
      <ExCard m={m} i={s.exercise} line={`${cap(setWord(m))} ${Math.min(s.set + 1, e.sets)} sur ${e.sets}, ${setLabel(e)}`} />
      <span className="gst-p2-time">
        {live
          ? rem != null
            ? `Fin auto dans ${mmss(Math.ceil(rem))}`
            : `En cours depuis ${mmss(elapsedSec(s, m.now))}`
          : s.phase === 'paused'
            ? 'En pause'
            : 'À venir'}
      </span>
      <div className="gst-p2-card">
        <Cover track={track} className="gst-p2-art" big />
        <div className="gst-p2-card-text">
          <span className="gst-p2-card-title">{track?.title ?? 'Ta playlist'}</span>
          <span className="gst-p2-card-sub">
            {track ? `${track.artist}${live ? ' · depuis le refrain' : ''}` : 'Le son démarre au Go'}
          </span>
        </div>
      </div>
      {next && <span className="gst-p2-next">Ensuite · {next}</span>}
    </>
  );
}

export function PageRest({ m }: { m: StoryModel }) {
  const { s, track } = m;
  const dur = restDuration(m);
  const e = exerciseAt(s);
  const nextSet = `${setWord(m)} ${Math.min(s.set + 1, e.sets)}/${e.sets} · ${setLabel(e)}`;
  let pill = 'Repos';
  let big: string;
  let sub: string;
  if (s.phase === 'rest') {
    big = mmss(Math.ceil(remainingSec(s, m.now) ?? 0));
    sub = `sur ${mmss(dur)} · ensuite ${s.restKind === 'exercise' ? preview(s, s.exercise) : nextSet}`;
  } else if (s.phase === 'overtime') {
    pill = 'Pas prêt · on attend';
    big = mmss(elapsedSec(s, m.now));
    sub = `sur ${mmss(dur)} · Go quand tu es prêt`;
  } else if (s.phase === 'paused') {
    pill = 'En pause';
    big = 'II';
    sub = 'Reprendre relance un décompte de 10 s';
  } else {
    big = mmss(dur);
    sub = 'prochain repos, après cette série';
  }
  const upcoming = s.restKind === 'exercise' && s.phase !== 'paused' ? Math.min(s.exercise, s.plan.length - 1) : s.exercise;
  const ue = exerciseAt(s, upcoming);
  return (
    <>
      <ExCard m={m} i={upcoming} line={`Ensuite : ${setWord(m)} ${Math.min((upcoming === s.exercise ? s.set : 0) + 1, ue.sets)} sur ${ue.sets}, ${setLabel(ue)}`} />
      <div className="gst-p3-center">
        <span className="gst-pill">{pill}</span>
        <span className="gst-p3-big">{big}</span>
        <span className="gst-p3-sub">{sub}</span>
      </div>
      <div className="gst-mini">
        {track?.cover ? <img className="gst-mini-cover" src={track.cover} alt="" /> : <div className="gst-mini-cover" />}
        <div className="gst-mini-text">
          <span className="gst-mini-title">{track?.title ?? 'En attente du Go'}</span>
          {track && <span className="gst-mini-sub">{track.artist}</span>}
        </div>
      </div>
    </>
  );
}

export function PageLast10({ m }: { m: StoryModel }) {
  const { s } = m;
  const rem = s.phase === 'rest' ? remainingSec(s, m.now) : null;
  const secs = rem != null && rem <= 10 ? Math.max(0, Math.ceil(rem)) : 10;
  return (
    <>
      <div className="gst-p4-center">
        <CadenceMark size={40} tile={false} on="#FFFFFF" off="rgba(255,255,255,.25)" head="#0F0D13" animated />
        <span className="gst-kicker plain">Ça repart dans</span>
        <span className="gst-p4-big">{secs}</span>
      </div>
      <div className="gst-p4-seg" aria-label={`${secs} secondes restantes`}>
        {Array.from({ length: 10 }, (_, i) => (
          <div key={i} className={`gst-p4-cell${i < 10 - secs ? ' gone' : ''}`} />
        ))}
      </div>
      <span className="gst-p4-note">Un tintement par seconde, double tintement au départ</span>
      <ExCard m={m} i={s.exercise} line={`${cap(setWord(m))} ${Math.min(s.set + 1, exerciseAt(s).sets)} sur ${exerciseAt(s).sets}, ${setLabel(exerciseAt(s))}`} />
    </>
  );
}

const WAVE = [8, 20, 32, 16, 28, 12, 24, 36, 20, 28, 12, 24, 16, 32, 12, 20, 8];

export function PageCoach({ m }: { m: StoryModel }) {
  const text = m.line ?? m.lastLine;
  return (
    <>
      <div className="gst-p5-center">
        <div className={`gst-p5-avatar${m.line ? ' talking' : ''}`} aria-hidden="true">
          {m.coach.avatar}
        </div>
        <span className="gst-p5-name">{m.coach.name}</span>
        <svg className={`gst-wave${m.line ? ' talking' : ''}`} width="200" height="36" viewBox="0 0 200 36" aria-hidden="true">
          <g fill="#fff">
            {WAVE.map((h, i) => (
              <rect key={i} x={i * 12} y={(36 - h) / 2} width="6" height={h} rx="3" style={{ animationDelay: `${(i % 5) * 0.11}s` }} />
            ))}
          </g>
        </svg>
      </div>
      <span className="gst-p5-line" aria-live="polite">
        {text ? `« ${text} »` : 'Ton coach parle aux moments clés de la séance.'}
      </span>
      {m.s.phase !== 'done' && (
        <ExCard m={m} i={m.s.exercise} line={`${cap(setWord(m))} ${Math.min(m.s.set + 1, exerciseAt(m.s).sets)} sur ${exerciseAt(m.s).sets}, ${setLabel(exerciseAt(m.s))}`} />
      )}
    </>
  );
}

export function StoryBody({ page, m }: { page: StoryPage; m: StoryModel }): ReactNode {
  switch (page) {
    case 1:
      return <PageExercise m={m} />;
    case 2:
      return <PageSet m={m} />;
    case 3:
      return <PageRest m={m} />;
    case 4:
      return <PageLast10 m={m} />;
    case 5:
      return <PageCoach m={m} />;
  }
}

export { PauseIcon };
