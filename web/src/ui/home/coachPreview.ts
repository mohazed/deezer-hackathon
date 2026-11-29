// Plays one line of a coach's voice.json (entry screen "Écouter"). Falls back to speechSynthesis.
import { resolveVoiceFile } from './logic';

interface Line {
  id: string;
  role?: string;
  text: string;
  file: string;
}

let current: HTMLAudioElement | null = null;

export function stopPreview() {
  current?.pause();
  current = null;
  if (typeof speechSynthesis !== 'undefined') speechSynthesis.cancel();
}

/** Plays `lineId` (default welcome) and resolves with its text once playback starts, or null. */
export async function playCoachLine(voiceUrl: string, lang: 'en' | 'fr', lineId = 'welcome'): Promise<string | null> {
  stopPreview();
  let line: Line | undefined;
  try {
    const r = await fetch(voiceUrl);
    const j = (await r.json()) as { lines?: Line[] };
    const lines = j.lines ?? [];
    line = lines.find((l) => l.id === lineId) ?? lines.find((l) => l.role === 'coach') ?? lines[0];
  } catch {
    line = undefined;
  }
  if (!line) return null;
  try {
    const a = new Audio(resolveVoiceFile(voiceUrl, line.file));
    current = a;
    await a.play();
    return line.text;
  } catch {
    if (typeof speechSynthesis === 'undefined') return null;
    const u = new SpeechSynthesisUtterance(line.text);
    u.lang = lang === 'fr' ? 'fr-FR' : 'en-US';
    speechSynthesis.speak(u);
    return line.text;
  }
}
