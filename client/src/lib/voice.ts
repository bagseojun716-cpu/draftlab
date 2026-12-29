/** Speaking to Dapty and hearing it, with what the browser itself offers. The phone app's page has neither. */
import { getLang } from '../../../shared/i18n.ts';
import { native } from './native.ts';

const SPOKEN = ['ko-KR', 'en-US', 'ja-JP', 'zh-CN', 'es-ES', 'pt-BR'];
const spoken = () => SPOKEN.find((x) => x.startsWith(getLang()))!;

interface Recognition {
  lang: string;
  interimResults: boolean;
  onresult: ((e: { results: ArrayLike<ArrayLike<{ transcript: string }>> }) => void) | null;
  onerror: ((e: { error: string }) => void) | null;
  onend: (() => void) | null;
  start(): void;
  stop(): void;
}
const w = window as unknown as Record<'SpeechRecognition' | 'webkitSpeechRecognition', (new () => Recognition) | undefined>;
const Listener = native() ? undefined : (w.SpeechRecognition ?? w.webkitSpeechRecognition);
export const canListen = !!Listener;

/** Writes down what is said until the player pauses. Gives back the way to stop. */
export function listen(on: { text: (s: string) => void; end: (error: string | null) => void }): () => void {
  const r = new Listener!();
  let error: string | null = null;
  r.lang = spoken();
  r.interimResults = true;
  r.onresult = (e) => on.text(Array.from(e.results, (x) => x[0].transcript).join(''));
  r.onerror = (e) => (error = e.error === 'aborted' || e.error === 'no-speech' ? null : e.error);
  r.onend = () => on.end(error);
  r.start();
  return () => r.stop();
}

export const canSpeak = !native() && 'speechSynthesis' in window;
export function speak(text: string, end: () => void) {
  speechSynthesis.cancel();
  const u = new SpeechSynthesisUtterance(text.replace(/\*\*/g, '').replace(/^- /gm, ''));
  u.lang = spoken();
  u.onend = u.onerror = end;
  speechSynthesis.speak(u);
}
export const hush = () => canSpeak && speechSynthesis.cancel();
