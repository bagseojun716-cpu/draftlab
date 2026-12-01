/** The Android app around this page. Absent in an ordinary browser. */
export interface NativeStatus {
  version: string;
  /** May draw over other apps. */
  overlayAllowed: boolean;
  /** Reading the screen right now. */
  running: boolean;
}

interface Bridge {
  status(): string;
  openOverlaySettings(): void;
  openAppInfo(): void;
  start(): void;
  stop(): void;
  openUrl(url: string): void;
  /** Overlay page only. Size in CSS pixels; 0 hides it without stopping the page. */
  setSize(w: number, h: number): void;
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
