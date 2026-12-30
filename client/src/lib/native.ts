/** The Android app around this page. Absent in an ordinary browser. */
import { t } from '../../../shared/i18n.ts';
export interface NativeStatus {
  version: string;
  /** May draw over other apps. */
  overlayAllowed: boolean;
  /** Reading the screen right now. */
  running: boolean;
  /** An API key has been entered. */
  hasKey: boolean;
  /** Overlay only: the whole screen in CSS pixels, long side first. */
  screen?: { w: number; h: number };
  /** When the window over the game last read a ban/pick screen (ms, 0 = none); older apps leave it out. */
  frameAt?: number;
}

interface Bridge {
  status(): string;
  openOverlaySettings(): void;
  openAppInfo(): void;
  start(): void;
  stop(): void;
  openUrl(url: string): void;
  /** The player's own API key, kept by the app outside the page. An empty string forgets it. */
  setApiKey(key: string): void;
  /** The text last copied, for the paste button; older apps leave it out. */
  clipboard?(): string;
  /** Overlay page only. Size and place in CSS pixels; a width of 0 hides it without stopping the page. */
  place(kind: 'bar' | 'panel', w: number, h: number, x: number, y: number): void;
  /** Overlay page only: the last frame has been handled, the next one may come. */
  frameDone(): void;
  /** Overlay page only: a line for the app's journal of the screen reading. */
  note?(text: string): void;
  /** What the screen reading did lately, one event per line; older apps leave it out. */
  journal?(): string;
}

declare global {
  interface Window {
    DraftNative?: Bridge;
    __onFrame?: (seq: number) => void;
    __onGone?: () => void;
    __onNativeStatus?: () => void;
  }
}

export const native = (): Bridge | null => window.DraftNative ?? null;
export const nativeStatus = (): NativeStatus | null => {
  const n = native();
  return n ? (JSON.parse(n.status()) as NativeStatus) : null;
};

/** Reads a page of one of the sites the app is allowed to ask; only works inside the app. */
export async function sitePage(url: string): Promise<string> {
  const r = await fetch(`/__site?url=${encodeURIComponent(url)}`);
  if (!r.ok) throw new Error(`${new URL(url).hostname} ${r.status}`);
  return r.text();
}

const PLAYER_ERROR: Record<number, string> = {
  400: t('플레이어 태그를 확인해 주세요.', 'Please check the player tag.'),
  401: t('API 키를 먼저 넣어 주세요.', 'Please enter an API key first.'),
  403: t('API 키가 맞지 않아요. 허용 IP가 45.79.218.79인 키인지 확인해 주세요.', 'The API key was refused. Check that the key allows the IP 45.79.218.79.'),
  404: t('그 태그의 플레이어가 없어요.', 'There is no player with that tag.'),
  429: t('요청이 너무 많았어요. 잠시 뒤 다시 눌러 주세요.', 'Too many requests. Please try again in a moment.'),
};
/** The official API's answer about one player. The app adds the key; the page never sees it again. */
export async function playerJson(tag: string, part: 'player' | 'battlelog' = 'player'): Promise<unknown> {
  if (!native()) throw new Error(t('웹에서는 게임 계정을 읽을 수 없어요. 앱에서 불러오거나 아래에서 직접 표시해 주세요.', 'The web page cannot read a game account. Load it in the app, or mark your brawlers below.'));
  const r = await fetch(`/__${part}?tag=${encodeURIComponent(tag)}`);
  if (!r.ok) throw new Error(PLAYER_ERROR[r.status] ?? t(`게임 서버에 연결하지 못했어요. (${r.status})`, `Could not reach the game server. (${r.status})`));
  return r.json();
}
