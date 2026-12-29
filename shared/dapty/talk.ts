/** What a free conversation needs and gives back. */
import { t } from '../i18n.ts';
import type { ToolReply } from './tools.ts';

export interface Talk {
  system: string;
  /** The earlier talk as plain text, oldest first. */
  past: { q: string; a: string }[];
  q: string;
  run: (tool: string, input: unknown) => Promise<ToolReply>;
  /** The answer so far. */
  onText?: (text: string) => void;
  /** The AI has begun to look something up. */
  onLook?: () => void;
  /** The service asks for a pause of so many seconds; the answer goes on after it. */
  onWait?: (seconds: number) => void;
  signal?: AbortSignal;
}
export interface Said {
  text: string;
  looked: ToolReply[];
}
export type Trouble = 'refused' | 'long';
export class TalkError extends Error {
  constructor(readonly trouble: Trouble) {
    super(trouble);
  }
}
export const talkTrouble = (e: TalkError) =>
  e.trouble === 'refused' ? t('AI가 이 질문에는 답하지 않았어요.', 'The AI declined to answer this question.') : t('AI가 답을 끝내지 못했어요. 조금 더 짧게 물어봐 주세요.', 'The AI could not finish. Try a shorter question.');

/** Told with the last results, when the look-ups are used up. */
export const LAST_LOOK = 'That was the last look-up. Answer now with what you have.';
