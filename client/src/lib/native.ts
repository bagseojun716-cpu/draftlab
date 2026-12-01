/** The Android app around this page. Absent in an ordinary browser. */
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
  /** Overlay page only. Size and place in CSS pixels; a width of 0 hides it without stopping the page. */
  place(kind: 'bar' | 'panel', w: number, h: number, x: number, y: number): void;
  /** Overlay page only: the last frame has been handled, the next one may come. */
  frameDone(): void;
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
  400: '플레이어 태그를 확인해 주세요.',
  401: 'API 키를 먼저 넣어 주세요.',
  403: 'API 키가 맞지 않아요. 허용 IP가 45.79.218.79인 키인지 확인해 주세요.',
  404: '그 태그의 플레이어가 없어요.',
  429: '요청이 너무 많았어요. 잠시 뒤 다시 눌러 주세요.',
};
/** The official API's answer about one player. The app adds the key; the page never sees it again. */
export async function playerJson(tag: string): Promise<unknown> {
  if (!native()) throw new Error('웹에서는 게임 계정을 읽을 수 없어요. 앱에서 불러오거나 아래에서 직접 표시해 주세요.');
  const r = await fetch(`/__player?tag=${encodeURIComponent(tag)}`);
  if (!r.ok) throw new Error(PLAYER_ERROR[r.status] ?? `게임 서버에 연결하지 못했어요. (${r.status})`);
  return r.json();
}
