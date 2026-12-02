/** Shows the phone's H.264 stream on a canvas, decoded in the browser (WebCodecs). */
import { getLang, t } from '../../../shared/i18n.ts';

export const videoSupported = () => typeof VideoDecoder !== 'undefined';

/** Splits an Annex-B byte stream into access units (pictures). */
class Splitter {
  private buf = new Uint8Array(0);
  private unit: Uint8Array[] = [];
  private hasPicture = false;
  private key = false;
  sps: Uint8Array | null = null;

  push(chunk: Uint8Array, emit: (data: Uint8Array<ArrayBuffer>, key: boolean) => void) {
    const b = new Uint8Array(this.buf.length + chunk.length);
    b.set(this.buf);
    b.set(chunk, this.buf.length);
    // Start codes (00 00 01); a NAL is complete once the next one begins.
    let from = -1;
    for (let i = 0; i + 2 < b.length; i++) {
      if (b[i] !== 0 || b[i + 1] !== 0 || b[i + 2] !== 1) continue;
      if (from >= 0) this.nal(b.subarray(from, i > from && b[i - 1] === 0 ? i - 1 : i), emit);
      from = i + 3;
      i += 2;
    }
    this.buf = from >= 0 ? b.slice(from - 3) : b;
  }

  private nal(n: Uint8Array, emit: (data: Uint8Array<ArrayBuffer>, key: boolean) => void) {
    if (!n.length) return;
    const type = n[0] & 31;
    const picture = type === 1 || type === 5;
    // A new picture starts with its first slice (first_mb_in_slice = 0) or with parameter sets.
    const starts = picture ? (n[1] & 0x80) !== 0 : type === 7 || type === 8 || type === 9;
    if (starts && this.hasPicture) this.flush(emit);
    if (type === 7) this.sps = n.slice();
    if (type === 5) this.key = true;
    if (picture) this.hasPicture = true;
    this.unit.push(n.slice());
  }

  private flush(emit: (data: Uint8Array<ArrayBuffer>, key: boolean) => void) {
    const out = new Uint8Array(this.unit.reduce((s, n) => s + n.length + 4, 0));
    let o = 0;
    for (const n of this.unit) {
      out.set([0, 0, 0, 1], o);
      out.set(n, o + 4);
      o += n.length + 4;
    }
    emit(out, this.key);
    this.unit = [];
    this.hasPicture = this.key = false;
  }
}

const hex = (n: number) => n.toString(16).padStart(2, '0');

/**
 * Plays the stream onto the canvas until it ends, and calls onFrame after each new picture.
 * Resolves 'unsupported' when this PC or browser cannot do it, so the caller can use screenshots.
 */
export async function playPhone(canvas: HTMLCanvasElement, signal: AbortSignal, onFrame: () => void): Promise<'ended' | 'unsupported'> {
  const res = await fetch('/api/phone/stream', { headers: { 'X-DraftLab': '1', 'X-Lang': getLang() }, signal });
  if (res.status === 501) return 'unsupported';
  if (!res.ok || !res.body) throw new Error(((await res.json().catch(() => ({}))) as { error?: string }).error ?? t(`폰 영상 ${res.status}`, `Phone video ${res.status}`));

  const ctx = canvas.getContext('2d', { willReadFrequently: true })!;
  let failed: Error | null = null;
  let decoded = 0;
  const decoder = new VideoDecoder({
    output: (f) => {
      decoded++;
      const k = Math.min(1, 900 / f.displayHeight);
      const w = Math.round(f.displayWidth * k);
      const h = Math.round(f.displayHeight * k);
      if (canvas.width !== w || canvas.height !== h) {
        canvas.width = w;
        canvas.height = h;
      }
      ctx.drawImage(f, 0, 0, w, h);
      f.close();
      onFrame();
    },
    error: (e) => (failed = e),
  });
  const reader = res.body.getReader();
  const split = new Splitter();
  let codec = '';
  let clock = 0;
  try {
    for (;;) {
      const { value, done } = await reader.read();
      if (done || signal.aborted) break;
      split.push(value, (data, key) => {
        if (failed) return;
        if (key && split.sps) {
          // Turning the phone changes the picture size, which starts a new video sequence.
          const c = `avc1.${hex(split.sps[1])}${hex(split.sps[2])}${hex(split.sps[3])}`;
          if (c !== codec) decoder.configure({ codec: (codec = c), optimizeForLatency: true });
        }
        if (codec) decoder.decode(new EncodedVideoChunk({ type: key ? 'key' : 'delta', timestamp: (clock += 1000), data }));
      });
      if (failed) throw failed;
    }
  } catch (e) {
    if (signal.aborted) return 'ended';
    if (failed && !decoded) return 'unsupported';
    throw e;
  } finally {
    await reader.cancel().catch(() => {});
    if (decoder.state !== 'closed') decoder.close();
  }
  return 'ended';
}
