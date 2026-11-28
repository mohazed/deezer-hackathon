// Coach settings (design/CoachSettings.dc.html): edit a coach's personality, listen, save; list of all coaches;
// "Créer mon coach". Saved prompts go to App state (+ localStorage) and Entry uses them at launch.
import { useEffect, useState } from 'react';
import type { Coach } from '../../session/types';
import { DEFAULT_COACH_ID, closestCoach, coachLinesAvailable, loadCoaches, prepareCoach } from '../../coach';
import { CUSTOM_COACH, NO_COACH, coachColor, coachEmoji, coachGradient, coachInitials, type CoachPrefs } from './logic';
import { coachCards, resolveCoach } from './Entry';
import { playCoachLine, stopPreview } from './coachPreview';
import { IconBack, IconChevron, IconPlus } from './icons';

export function CoachSettings({
  coachPrefs,
  onCoachPrefs,
  onBack,
}: {
  coachPrefs: CoachPrefs;
  onCoachPrefs: (p: CoachPrefs) => void;
  onBack: () => void;
}) {
  const [coaches, setCoaches] = useState<Coach[]>([]);
  const [llmReady, setLlmReady] = useState<boolean | null>(null);
  const [editId, setEditId] = useState(coachPrefs.coachId === NO_COACH ? DEFAULT_COACH_ID : coachPrefs.coachId);
  const [text, setText] = useState<string | null>(null); // null = not loaded yet
  const [previewing, setPreviewing] = useState<string | null>(null);
  const [saved, setSaved] = useState(false);

  const promptFor = (id: string, cs: Coach[]) => coachPrefs.prompts[id] ?? cs.find((c) => c.id === id)?.prompt ?? '';
  useEffect(() => {
    loadCoaches().then(
      (cs) => {
        setCoaches(cs);
        setText((t) => t ?? promptFor(editId, cs));
      },
      () => setCoaches([]),
    );
    coachLinesAvailable().then(setLlmReady, () => setLlmReady(false));
    return () => stopPreview();
  }, []);

  const custom = editId === CUSTOM_COACH;
  const preset = coaches.find((c) => c.id === editId);
  const value = text ?? '';
  const draftPrefs: CoachPrefs = { coachId: editId, prompts: { ...coachPrefs.prompts, [editId]: value } };
  const { voiceCoach, edited } = resolveCoach(coaches, draftPrefs);
  const offlineNote =
    edited && llmReady === false && voiceCoach
      ? custom
        ? `Hors ligne, je ne peux pas écrire de nouvelles répliques. Je prends le coach le plus proche de ta description : ${voiceCoach.name}.`
        : `Hors ligne, tes changements ne seront pas appliqués : ${voiceCoach.name} garde ses répliques d'origine.`
      : null;

  const open = (id: string) => {
    stopPreview();
    setPreviewing(null);
    setSaved(false);
    setEditId(id);
    setText(promptFor(id, coaches));
    window.scrollTo({ top: 0, behavior: 'smooth' });
  };

  const listen = async () => {
    const c = custom && value.trim() && coaches.length ? closestCoach(coaches, value) : voiceCoach;
    if (!c) return;
    setPreviewing('…');
    const line = await playCoachLine(c.voiceUrl, c.lang);
    setPreviewing(line ?? 'Voix indisponible');
  };

  const save = () => {
    if (custom && !value.trim()) return;
    const prompts = { ...coachPrefs.prompts };
    if (!custom && preset && value.trim() === preset.prompt.trim()) delete prompts[editId];
    else prompts[editId] = value;
    onCoachPrefs({ coachId: editId, prompts });
    setSaved(true);
    // Warm the generated lines when a server can write them; Entry's launch then hits the cache.
    if (edited && llmReady) {
      const baseId = custom ? (voiceCoach?.id ?? editId) : editId;
      void prepareCoach(baseId, edited).catch(() => undefined);
    }
  };

  const reset = () => {
    if (preset) {
      setText(preset.prompt);
      setSaved(false);
    }
  };

  const name = custom ? 'Mon coach' : (preset?.name ?? '…');
  const status = saved
    ? 'Enregistré, c’est ton coach du jour'
    : editId === coachPrefs.coachId
      ? 'Coach du jour'
      : custom
        ? 'Décris sa personnalité'
        : (preset?.tagline ?? '');
  const lang = custom ? voiceCoach?.lang : preset?.lang;
  const cards = coachCards(coaches, coachPrefs, custom ? voiceCoach : undefined);

  return (
    <div className="en cs">
      <header className="cs-top">
        <button className="en-icon" onClick={onBack} aria-label="Retour">
          <IconBack />
        </button>
        <div className="cs-tt">
          <span>Réglages › Cadence</span>
          <h1>Mes coachs</h1>
        </div>
      </header>

      <section className="cs-edit">
        <div className="cs-who">
          <span className="cs-av lg" aria-hidden="true" style={coachGradient(coachColor(editId))}>
            {coachEmoji(editId) ?? coachInitials(editId, name)}
          </span>
          <div className="cs-who-m">
            <b>{name}</b>
            <span>{status}</span>
          </div>
        </div>
        <label htmlFor="cs-prompt" className="cs-lbl">
          Personnalité
        </label>
        <textarea
          id="cs-prompt"
          className="cs-ta"
          rows={4}
          value={value}
          onChange={(e) => {
            setText(e.target.value);
            setSaved(false);
          }}
          placeholder="ex. Une ancienne championne de 400 m, exigeante mais drôle, qui me tutoie."
        />
        {!custom && preset && value.trim() !== preset.prompt.trim() && (
          <button className="cs-reset" onClick={reset}>
            Revenir à la personnalité d'origine
          </button>
        )}
        <div className="cs-tiles">
          <div>
            <span>Voix</span>
            <b>{custom ? (voiceCoach ? `Comme ${voiceCoach.name}` : 'Gradium') : 'Gradium'}</b>
          </div>
          <div>
            <span>Langue</span>
            <b>{lang === 'en' ? 'English' : lang === 'fr' ? 'Français' : '…'}</b>
          </div>
        </div>
        {(previewing || offlineNote) && (
          <p className={previewing ? 'en-quote' : 'en-note'} role="status">
            {previewing ? `« ${previewing} »` : offlineNote}
          </p>
        )}
        <div className="cs-btns">
          <button className="pill-g" onClick={() => void listen()} disabled={!voiceCoach}>
            Écouter
          </button>
          <button className="pill-w" onClick={save} disabled={custom && !value.trim()}>
            {saved ? 'Enregistré' : 'Enregistrer'}
          </button>
        </div>
      </section>

      <section className="cs-list">
        <span className="cs-lbl">Tous les coachs</span>
        {cards.map((c) => (
          <button key={c.id} className={`cs-item${c.id === editId ? ' on' : ''}`} onClick={() => open(c.id)}>
            <span className="cs-av" aria-hidden="true" style={coachGradient(coachColor(c.id))}>
              {coachEmoji(c.id) ?? coachInitials(c.id, c.name)}
            </span>
            <span className="cs-item-m">
              <b>
                {c.name}
                {coachPrefs.prompts[c.id] && c.id !== CUSTOM_COACH ? <em>modifié</em> : null}
              </b>
              <span>
                {c.lang.toUpperCase()} · {c.tagline}
              </span>
            </span>
            <IconChevron />
          </button>
        ))}
        {coaches.length === 0 && <p className="en-muted">Chargement des coachs…</p>}
      </section>

      <div className="en-cta">
        <button className="cs-new" onClick={() => open(CUSTOM_COACH)}>
          <IconPlus />
          Créer mon coach
        </button>
      </div>
    </div>
  );
}
