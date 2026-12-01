/** Helpers for grabbing frames from a shared screen and spotting when the draft screen changed. */

const SIG_W = 48;
const SIG_H = 27;
const MAX_W = 1600;

type Source = HTMLVideoElement | HTMLImageElement | ImageBitmap;

const dims = (src: Source) =>
  src instanceof HTMLVideoElement
    ? { w: src.videoWidth, h: src.videoHeight }
    : src instanceof HTMLImageElement
      ? { w: src.naturalWidth, h: src.naturalHeight }
      : { w: src.width, h: src.height };

/** Tiny grayscale thumbnail used to detect changes between frames. */
export function signature(src: Source): Uint8Array | null {
  const { w, h } = dims(src);
  if (!w || !h) return null;
  const c = document.createElement('canvas');
  c.width = SIG_W;
  c.height = SIG_H;
  const ctx = c.getContext('2d', { willReadFrequently: true })!;
  ctx.drawImage(src, 0, 0, SIG_W, SIG_H);
  const d = ctx.getImageData(0, 0, SIG_W, SIG_H).data;
  const out = new Uint8Array(SIG_W * SIG_H);
  for (let i = 0; i < out.length; i++) out[i] = (d[i * 4] * 299 + d[i * 4 + 1] * 587 + d[i * 4 + 2] * 114) / 1000;
  return out;
}

/** Mean absolute difference (0..255) between two signatures. */
export function difference(a: Uint8Array | null, b: Uint8Array | null): number {
  if (!a || !b || a.length !== b.length) return 255;
  let s = 0;
  for (let i = 0; i < a.length; i++) s += Math.abs(a[i] - b[i]);
  return s / a.length;
}

/** JPEG data URL of the frame, scaled down to keep uploads small. */
export function toDataUrl(src: Source, quality = 0.85): string {
  const { w, h } = dims(src);
  const scale = Math.min(1, MAX_W / w);
  const c = document.createElement('canvas');
  c.width = Math.round(w * scale);
  c.height = Math.round(h * scale);
  c.getContext('2d')!.drawImage(src, 0, 0, c.width, c.height);
  return c.toDataURL('image/jpeg', quality);
}

export async function fileToImage(file: Blob): Promise<HTMLImageElement> {
  const url = URL.createObjectURL(file);
  try {
    const img = new Image();
    img.src = url;
    await img.decode();
    return img;
  } finally {
    setTimeout(() => URL.revokeObjectURL(url), 10_000);
  }
}
