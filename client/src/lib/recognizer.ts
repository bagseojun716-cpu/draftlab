/**
 * Free, local recognition of the Brawl Stars ranked draft screen.
 *
 * Real screen layout (measured from phone screenshots):
 *  - our picks: big portraits in the 3 blue cards on the left; a green ✓ next to the
 *    pick number means locked (before that the card shows the teammate's "wants to play").
 *  - our bans: small head icons at the right edge of each card (with a red ⊘ once locked).
 *  - enemy picks: portraits in the 3 red slots at the bottom; enemy bans: head icons under them.
 *
 * Picks are matched against brawler portraits:
 *   score = 0.65 × pixel correlation (shape) + 0.35 × chromaticity-histogram overlap (colour)
 * Ban icons are the brawlers' emoji, matched in emojiMatch.ts without any teaching; an image
 * the user taught for a ban is only used when no emoji fits. Skins (e.g. Pro Pass) that differ
 * from the default portrait are taught by the user.
 * Map names are read in mapTitle.ts, pick numbers in pickOrder.ts.
 */
import { t } from '../../../shared/i18n.ts';
import type { Brawler, Side } from '../../../shared/types.ts';
import { buildEmoji, type EmojiTemplate, rankEmoji, WIN } from './emojiMatch.ts';
import { emojiUrl, loadArt, portraitUrl } from './images.ts';
import { sleep } from './ticker.ts';

export type SlotKind = 'bans' | 'ally' | 'enemy';
export type TemplateKind = 'pick' | 'ban' | 'map';
export interface SlotDef {
  id: string;
  kind: SlotKind;
  i: number;
  label: string;
}
export const SLOTS: SlotDef[] = [
  ...[0, 1, 2].map((i) => ({ id: `bans-${i}`, kind: 'bans' as const, i, label: t(`우리 밴 ${i + 1}`, `Our ban ${i + 1}`) })),
  ...[3, 4, 5].map((i) => ({ id: `bans-${i}`, kind: 'bans' as const, i, label: t(`상대 밴 ${i - 2}`, `Enemy ban ${i - 2}`) })),
  ...[0, 1, 2].map((i) => ({ id: `ally-${i}`, kind: 'ally' as const, i, label: t(`우리 ${i + 1}`, `Ours ${i + 1}`) })),
  ...[0, 1, 2].map((i) => ({ id: `enemy-${i}`, kind: 'enemy' as const, i, label: t(`상대 ${i + 1}`, `Enemy ${i + 1}`) })),
];
const isBan = (s: SlotDef) => s.kind === 'bans';

/** Box in fractions of the frame (0..1). */
export interface Box {
  x: number;
  y: number;
  w: number;
  h: number;
}
export interface Calibration {
  aspect: number;
  boxes: Record<string, Box>;
  /** Where the green "locked" ✓ appears, relative to each pick slot's box (in box widths/heights). */
  locks?: Record<string, Box>;
  /** Minimum score to accept a match (0..1). */
  minScore: number;
  /** Required lead over the runner-up. */
  minMargin: number;
  preset?: boolean;
}
export interface SlotResult {
  slot: SlotDef;
  key: string | null;
  best: string | null;
  score: number;
  second: string | null;
  secondScore: number;
  /** Whether it is final: green ✓ on a pick, red ⊘ on a ban. */
  locked?: boolean;
  /** Ban slots: the answer came from the emoji set (stricter thresholds). */
  emoji?: boolean;
}
export interface TaughtImage {
  id: number;
  brawler: string;
  image: string;
  note: string;
  kind: TemplateKind;
}

export type FrameSource = HTMLVideoElement | HTMLImageElement | HTMLCanvasElement;

const S = 20; // descriptor resolution (S×S RGB)
const BINS = 8; // chromaticity bins per axis (+1 bin for near-black)
const W_SHAPE = 0.65;
const W_COLOR = 0.35;

export const DEFAULT_MIN_SCORE = 0.55;
export const DEFAULT_MIN_MARGIN = 0.03;
const LOCK_GREEN_RATIO = 0.05;
const LOCK_RED_RATIO = 0.15; // measured: 0.30+ with ⊘, 0.00 without
/** Missing pictures are asked for again after this, then ever more rarely; a brand-new brawler may have none yet. */
const FILL_FIRST_MS = 3000;
const FILL_MOST_MS = 60_000;
const FILL_TRIES = 15;
/** Brawler key used for images taught as "empty slot". */
export const EMPTY_KEY = '__EMPTY__';

// ---------- built-in layout (phone, measured on a 2000×900 / 20:9 screenshot) ----------
// Units: pixels at a screen height of 900, measured from the left edge. The game scales its
// UI with screen height and anchors this panel to the left, so this adapts to other widths.
const PRESET_H = 900;
const PRESET_SLOTS: Record<string, [number, number, number, number]> = {
  'bans-0': [591, 123, 84, 84],
  'bans-1': [579, 293, 84, 84],
  'bans-2': [566, 461, 84, 84],
  'bans-3': [159, 790, 84, 84],
  'bans-4': [328, 790, 84, 84],
  'bans-5': [497, 790, 84, 84],
  'ally-0': [70, 110, 180, 160],
  'ally-1': [70, 280, 180, 160],
  'ally-2': [70, 450, 180, 160],
  'enemy-0': [137, 680, 132, 125],
  'enemy-1': [307, 680, 132, 125],
  'enemy-2': [474, 680, 132, 125],
};
const PRESET_LOCKS: Record<string, [number, number, number, number]> = {
  'ally-0': [625, 215, 75, 60],
  'ally-1': [618, 385, 75, 60],
  'ally-2': [605, 555, 75, 60],
  'enemy-0': [228, 770, 55, 50],
  'enemy-1': [398, 770, 55, 50],
  'enemy-2': [565, 770, 55, 50],
};
/** Side of a ban box in preset units; a box of another size is rescaled to this. */
const BAN_BOX = 84;
/** Centre of the red ⊘ relative to the icon centre, in preset units. */
const BAN_MARK: Record<'ours' | 'theirs', [number, number]> = { ours: [23, 26], theirs: [37, 26] };
// On the 9 reference shots real bans scored 0.78+ and empty slots at most 0.66.
export const EMOJI_MIN_SCORE = 0.72;
export const EMOJI_MIN_MARGIN = 0.12;

export function presetCalibration(w: number, h: number): Calibration {
  const k = h / PRESET_H;
  const frac = ([x, y, bw, bh]: number[]): Box => ({ x: (x * k) / w, y: (y * k) / h, w: (bw * k) / w, h: (bh * k) / h });
  const boxes: Record<string, Box> = {};
  for (const [id, b] of Object.entries(PRESET_SLOTS)) boxes[id] = frac(b);
  const locks: Record<string, Box> = {};
  for (const [id, [lx, ly, lw, lh]] of Object.entries(PRESET_LOCKS)) {
    const [sx, sy, sw, sh] = PRESET_SLOTS[id];
    locks[id] = { x: (lx - sx) / sw, y: (ly - sy) / sh, w: lw / sw, h: lh / sh };
  }
  return {
    aspect: w / h,
    boxes,
    locks,
    minScore: DEFAULT_MIN_SCORE,
    minMargin: DEFAULT_MIN_MARGIN,
    preset: true,
  };
}

export function frameSize(src: FrameSource) {
  if (src instanceof HTMLVideoElement) return { w: src.videoWidth, h: src.videoHeight };
  if (src instanceof HTMLImageElement) return { w: src.naturalWidth, h: src.naturalHeight };
  return { w: src.width, h: src.height };
}

const frameCanvas = document.createElement('canvas');
const frameCtx = frameCanvas.getContext('2d', { willReadFrequently: true })!;
frameCtx.imageSmoothingQuality = 'high';
/**
 * Copies the frame once into a CPU-side canvas (at most 900 px high). Recognition draws from the
 * frame hundreds of times; doing that from a video or GPU canvas is many times slower.
 * The returned canvas is reused by the next call.
 */
export function prepareFrame(src: FrameSource): HTMLCanvasElement {
  const { w, h } = frameSize(src);
  const k = Math.min(1, PRESET_H / h);
  const cw = Math.max(1, Math.round(w * k));
  const ch = Math.max(1, Math.round(h * k));
  if (frameCanvas.width !== cw || frameCanvas.height !== ch) {
    frameCanvas.width = cw;
    frameCanvas.height = ch;
  }
  frameCtx.drawImage(src, 0, 0, cw, ch);
  return frameCanvas;
}

// ---------- descriptors ----------
interface Desc {
  v: Float32Array; // mean-centred, unit-length RGB pixels (masked pixels are 0)
  h: Float32Array; // sqrt of normalised chromaticity histogram
}
interface DescOpts {
  /** Ignore the lower-right area (where the red ⊘ sits on ban icons). */
  maskBan?: boolean;
  /** Ignore pixels close to the crop's border colour (card background). */
  dropBg?: boolean;
}

const scratch = document.createElement('canvas');
scratch.width = S;
scratch.height = S;
const sctx = scratch.getContext('2d', { willReadFrequently: true })!;
sctx.imageSmoothingQuality = 'high';

function describe(src: CanvasImageSource, sx: number, sy: number, sw: number, sh: number, opts: DescOpts = {}): Desc {
  sctx.fillStyle = '#000';
  sctx.fillRect(0, 0, S, S);
  sctx.drawImage(src, sx, sy, sw, sh, 0, 0, S, S);
  const d = sctx.getImageData(0, 0, S, S).data;
  const n = S * S;

  let bg: [number, number, number] | null = null;
  if (opts.dropBg) {
    const ring: number[][] = [[], [], []];
    for (let p = 0; p < n; p++) {
      const x = p % S;
      const y = (p / S) | 0;
      if (x === 0 || y === 0 || x === S - 1 || (y === S - 1 && x < S / 2)) for (let c = 0; c < 3; c++) ring[c].push(d[p * 4 + c]);
    }
    bg = ring.map((a) => a.sort((p, q) => p - q)[a.length >> 1]) as [number, number, number];
  }
  const keep = new Uint8Array(n);
  let kept = 0;
  for (let p = 0; p < n; p++) {
    const x = (p % S) / S;
    const y = ((p / S) | 0) / S;
    const r = d[p * 4];
    const g = d[p * 4 + 1];
    const b = d[p * 4 + 2];
    let ok = true;
    // Ban icons: skip the red ⊘ corner, and the top strip (on the enemy side the pick slot
    // above overlaps it and changes during the draft).
    if (opts.maskBan && (y < 0.22 || (x >= 0.5 && y >= 0.45))) ok = false;
    if (ok && opts.maskBan && r > 170 && g < 70 && b < 80) ok = false; // stray ⊘ red
    if (ok && bg && Math.abs(r - bg[0]) + Math.abs(g - bg[1]) + Math.abs(b - bg[2]) < 75) ok = false;
    if (ok) {
      keep[p] = 1;
      kept++;
    }
  }
  if (kept < n * 0.15) keep.fill(1), (kept = n); // too little left: fall back to the whole crop

  const v = new Float32Array(n * 3);
  const h = new Float32Array(BINS * BINS + 1);
  const mean = [0, 0, 0];
  for (let p = 0; p < n; p++) {
    if (!keep[p]) continue;
    const r = d[p * 4];
    const g = d[p * 4 + 1];
    const b = d[p * 4 + 2];
    mean[0] += r;
    mean[1] += g;
    mean[2] += b;
    const sum = r + g + b;
    if (sum < 45) h[BINS * BINS]++;
    else h[Math.min(BINS - 1, Math.floor((r / sum) * BINS)) * BINS + Math.min(BINS - 1, Math.floor((g / sum) * BINS))]++;
  }
  for (let c = 0; c < 3; c++) mean[c] /= kept;
  let norm = 0;
  for (let p = 0; p < n; p++) {
    if (!keep[p]) continue;
    for (let c = 0; c < 3; c++) {
      const val = d[p * 4 + c] - mean[c];
      v[p * 3 + c] = val;
      norm += val * val;
    }
  }
  norm = Math.sqrt(norm) || 1;
  for (let i = 0; i < v.length; i++) v[i] /= norm;
  for (let i = 0; i < h.length; i++) h[i] = Math.sqrt(h[i] / kept);
  return { v, h };
}

function similarity(a: Desc, b: Desc): number {
  return W_SHAPE * dot(a.v, b.v) + W_COLOR * dot(a.h, b.h);
}

function dot(a: Float32Array, b: Float32Array) {
  let s = 0;
  for (let i = 0; i < a.length; i++) s += a[i] * b[i];
  return s;
}

/** Square crops inside a slot box: full size, plus shifted and zoomed-in variants. */
function slotCrops(bx: number, by: number, bw: number, bh: number) {
  const out: [number, number, number][] = [];
  const side0 = Math.min(bw, bh);
  for (const scale of [1, 0.88, 0.76]) {
    const side = side0 * scale;
    const dx = bw - side;
    const dy = bh - side;
    const xs = dx > 1 ? [0, 0.5, 1] : [0.5];
    const ys = dy > 1 ? [0, 0.5, 1] : [0.5];
    for (const fx of xs) for (const fy of ys) out.push([bx + dx * fx, by + dy * fy, side]);
  }
  return out;
}

function centreSquare(bx: number, by: number, bw: number, bh: number): [number, number, number] {
  const side = Math.min(bw, bh);
  return [bx + (bw - side) / 2, by + (bh - side) / 2, side];
}

interface Template {
  key: string;
  d: Desc;
  taughtId?: number;
}

const BAN_OPTS: DescOpts = { maskBan: true, dropBg: true };

export class Recognizer {
  private pick: Template[] = [];
  private ban: Template[] = [];
  private emoji: EmojiTemplate[] = [];
  private cache = new Map<string, { sig: Float32Array; res: SlotResult }>();

  static async create(roster: Brawler[], taught: TaughtImage[]): Promise<Recognizer> {
    const r = new Recognizer();
    const known = roster.filter((b) => b.id);
    const faces = await r.load(known, r.addPortrait);
    const emoji = await r.load(known, r.addEmoji);
    for (const one of taught) await r.addTaught(one);
    if (faces.length || emoji.length) void r.fill(faces, emoji);
    return r;
  }

  private stopped = false;
  /** This recognizer is no longer used: stop asking for its missing pictures. */
  stop() {
    this.stopped = true;
  }

  private addPortrait = async (b: Brawler) => {
    const img = await loadArt(portraitUrl(b.id!));
    const w = img.width;
    for (const s of [1, 0.82]) {
      const side = w * s;
      this.pick.push({ key: b.key, d: describe(img, (w - side) / 2, (w - side) / 2, side, side) });
    }
  };
  private addEmoji = async (b: Brawler) => {
    this.emoji.push(buildEmoji(b.key, await loadArt(emojiUrl(b.id!))));
  };

  /** Loads one kind of picture for these brawlers; returns those it could not get. */
  private async load(list: Brawler[], add: (b: Brawler) => Promise<void>): Promise<Brawler[]> {
    const got = await Promise.all(list.map((b) => add(b).then(() => true, () => false)));
    return list.filter((_, i) => !got[i]);
  }

  /** Without its picture a brawler is never recognised, so what a weak connection kept away is asked for again. */
  private async fill(faces: Brawler[], emoji: Brawler[]) {
    for (let wait = FILL_FIRST_MS, tries = 0; tries < FILL_TRIES && (faces.length || emoji.length); tries++, wait = Math.min(wait * 2, FILL_MOST_MS)) {
      await sleep(wait);
      if (this.stopped) return;
      const before = faces.length + emoji.length;
      faces = await this.load(faces, this.addPortrait);
      emoji = await this.load(emoji, this.addEmoji);
      // Answers given without the new pictures are worked out again.
      if (faces.length + emoji.length < before) this.cache.clear();
    }
  }

  async addTaught(t: TaughtImage) {
    if (t.kind === 'map') return; // taught by an older version; names are read without teaching now
    const img = await loadArt(t.image);
    const { width: w, height: h } = img;
    if (t.kind === 'ban') this.ban.push({ key: t.brawler, d: describe(img, 0, 0, w, h, BAN_OPTS), taughtId: t.id });
    else this.pick.push({ key: t.brawler, d: describe(img, 0, 0, w, h), taughtId: t.id });
    this.cache.clear();
  }

  removeTaught(id: number) {
    this.pick = this.pick.filter((t) => t.taughtId !== id);
    this.ban = this.ban.filter((t) => t.taughtId !== id);
    this.cache.clear();
  }

  get counts() {
    return {
      pick: this.pick.length,
      emoji: this.emoji.length,
      ban: new Set(this.ban.filter((t) => t.key !== EMPTY_KEY).map((t) => t.key)).size,
    };
  }

  /** Recognises the given slots. With useCache, slots whose pixels did not change reuse the last answer. */
  recognize(src: FrameSource, calib: Calibration, slots: SlotDef[] = SLOTS, useCache = true): SlotResult[] {
    const { w, h } = frameSize(src);
    if (!w || !h) return [];
    const out: SlotResult[] = [];
    for (const slot of slots) {
      const box = calib.boxes[slot.id];
      if (!box) continue;
      const bx = box.x * w;
      const by = box.y * h;
      const bw = box.w * w;
      const bh = box.h * h;
      if (bw < 4 || bh < 4) continue;
      const ban = isBan(slot);
      const opts = ban ? BAN_OPTS : {};
      const lockBox = !ban && calib.locks?.[slot.id];
      let locked: boolean | undefined;
      if (lockBox) locked = greenRatio(src, bx + lockBox.x * bw, by + lockBox.y * bh, lockBox.w * bw, lockBox.h * bh) >= LOCK_GREEN_RATIO;
      else if (ban) {
        // A ban only counts once the red ⊘ is drawn on it; before that the teammate is still choosing.
        const k = Math.min(bw, bh) / BAN_BOX;
        const [mx, my] = slot.i < 3 ? BAN_MARK.ours : BAN_MARK.theirs;
        locked = redRatio(src, bx + bw / 2 + (mx - 24) * k, by + bh / 2 + (my - 24) * k, 48 * k, 48 * k) >= LOCK_RED_RATIO;
      }

      const quick = describe(src, bx, by, bw, bh).v;
      const prev = useCache ? this.cache.get(slot.id) : undefined;
      if (prev && dot(prev.sig, quick) > 0.995) {
        out.push(judge({ ...prev.res, locked }, calib));
        continue;
      }

      if (ban && this.emoji.length) {
        const ranked = this.rankBan(src, slot, bx + bw / 2, by + bh / 2, BAN_BOX / Math.min(bw, bh));
        const [a, b] = ranked;
        const sure = !!a && a.score >= EMOJI_MIN_SCORE && a.score - (b?.score ?? 0) >= EMOJI_MIN_MARGIN;
        // Without a taught image to fall back on, report the emoji result either way.
        if (sure || !this.ban.length) {
          const res: SlotResult = { slot, key: null, best: a?.key ?? null, score: a?.score ?? 0, second: b?.key ?? null, secondScore: b?.score ?? 0, locked, emoji: true };
          this.cache.set(slot.id, { sig: quick, res });
          out.push(judge(res, calib));
          continue;
        }
      }

      const crops = slotCrops(bx, by, bw, bh).map(([x, y, s]) => describe(src, x, y, s, s, opts));
      const bestBy = new Map<string, number>();
      for (const t of ban ? this.ban : this.pick) {
        let m = -1;
        for (const c of crops) {
          const s = similarity(c, t.d);
          if (s > m) m = s;
        }
        if (m > (bestBy.get(t.key) ?? -1)) bestBy.set(t.key, m);
      }
      const ranked = [...bestBy.entries()].sort((a, b) => b[1] - a[1]);
      const res: SlotResult = {
        slot,
        key: null,
        best: ranked[0]?.[0] ?? null,
        score: ranked[0]?.[1] ?? 0,
        second: ranked[1]?.[0] ?? null,
        secondScore: ranked[1]?.[1] ?? 0,
        locked,
      };
      this.cache.set(slot.id, { sig: quick, res });
      out.push(judge(res, calib));
    }
    return out;
  }

  /** Ranks emoji for a ban icon centred at (cx, cy); unitsPerPx converts frame pixels to preset units. */
  rankBan(src: FrameSource, slot: SlotDef, cx: number, cy: number, unitsPerPx: number) {
    const side = WIN / unitsPerPx;
    wctx.clearRect(0, 0, WIN, WIN);
    wctx.drawImage(src, cx - side / 2, cy - side / 2, side, side, 0, 0, WIN, WIN);
    const [mx, my] = slot.i < 3 ? BAN_MARK.ours : BAN_MARK.theirs;
    return rankEmoji(this.emoji, wctx.getImageData(0, 0, WIN, WIN).data, mx, my);
  }

  /** PNG of the slot's centred square, used for thumbnails and for teaching. */
  crop(src: FrameSource, box: Box, size = 64): string {
    const { w, h } = frameSize(src);
    const [x, y, s] = centreSquare(box.x * w, box.y * h, box.w * w, box.h * h);
    return toPng(src, x, y, s, s, size, size);
  }
}

function toPng(src: FrameSource, x: number, y: number, w: number, h: number, ow: number, oh: number) {
  const c = document.createElement('canvas');
  c.width = ow;
  c.height = oh;
  const ctx = c.getContext('2d')!;
  ctx.imageSmoothingQuality = 'high';
  ctx.drawImage(src, x, y, w, h, 0, 0, ow, oh);
  return c.toDataURL('image/png');
}

const winCanvas = document.createElement('canvas');
winCanvas.width = WIN;
winCanvas.height = WIN;
const wctx = winCanvas.getContext('2d', { willReadFrequently: true })!;
wctx.imageSmoothingQuality = 'high';

const lockCanvas = document.createElement('canvas');
const lockCtx = lockCanvas.getContext('2d', { willReadFrequently: true })!;
const isGreen = (r: number, g: number, b: number) => g > 150 && g - r > 60 && g - b > 60;
const isRed = (r: number, g: number, b: number) => r > 215 && g < 70 && b < 70;
/** Share of bright-green pixels (the lock ✓) in a rectangle. */
const greenRatio = (src: FrameSource, x: number, y: number, w: number, h: number) => colorRatio(src, x, y, w, h, isGreen);
/** Share of bright-red pixels (the ban ⊘) in a rectangle. */
const redRatio = (src: FrameSource, x: number, y: number, w: number, h: number) => colorRatio(src, x, y, w, h, isRed);
function colorRatio(src: FrameSource, x: number, y: number, w: number, h: number, hit: (r: number, g: number, b: number) => boolean): number {
  const W = 24;
  const H = Math.max(4, Math.round((W * h) / w));
  lockCanvas.width = W;
  lockCanvas.height = H;
  lockCtx.drawImage(src, x, y, w, h, 0, 0, W, H);
  const d = lockCtx.getImageData(0, 0, W, H).data;
  let n = 0;
  for (let i = 0; i < d.length; i += 4) {
    const r = d[i];
    const g = d[i + 1];
    const b = d[i + 2];
    if (hit(r, g, b)) n++;
  }
  return n / (W * H);
}

function judge(r: SlotResult, calib: Calibration): SlotResult {
  const minScore = r.emoji ? EMOJI_MIN_SCORE : calib.minScore;
  const minMargin = r.emoji ? EMOJI_MIN_MARGIN : calib.minMargin;
  const ok = r.best !== null && r.best !== EMPTY_KEY && r.score >= minScore && r.score - r.secondScore >= minMargin;
  return { ...r, key: ok ? r.best : null };
}

// ---------- calibration storage (per aspect ratio, in this browser) ----------
const CAL_PREFIX = 'draftlab.calib.';

/** Saved calibration for this aspect ratio, else the built-in phone layout. */
export function loadCalibration(aspect: number, w = 0, h = 0): Calibration | null {
  let best: Calibration | null = null;
  let bestDiff = 0.03;
  for (let i = 0; i < localStorage.length; i++) {
    const k = localStorage.key(i)!;
    if (!k.startsWith(CAL_PREFIX)) continue;
    try {
      const c = JSON.parse(localStorage.getItem(k)!) as Calibration;
      const diff = Math.abs(c.aspect - aspect);
      if (diff < bestDiff) {
        best = c;
        bestDiff = diff;
      }
    } catch {
      /* ignore */
    }
  }
  if (best) return best;
  return w && h ? presetCalibration(w, h) : null;
}

export function saveCalibration(c: Calibration) {
  localStorage.setItem(CAL_PREFIX + c.aspect.toFixed(3), JSON.stringify({ ...c, preset: false }));
}

export function clearCalibration(aspect: number) {
  for (const k of Object.keys(localStorage)) {
    if (!k.startsWith(CAL_PREFIX)) continue;
    const a = Number(k.slice(CAL_PREFIX.length));
    if (Math.abs(a - aspect) < 0.03) localStorage.removeItem(k);
  }
}

/** Fills the boxes between the first and last slot of a group by linear interpolation. */
export function interpolateGroups(boxes: Record<string, Box>): Record<string, Box> {
  const out = { ...boxes };
  const groups = [
    ['bans-0', 'bans-1', 'bans-2'],
    ['bans-3', 'bans-4', 'bans-5'],
    ['ally-0', 'ally-1', 'ally-2'],
    ['enemy-0', 'enemy-1', 'enemy-2'],
  ];
  for (const g of groups) {
    const first = out[g[0]];
    const last = out[g[g.length - 1]];
    if (!first || !last) continue;
    g.forEach((id, j) => {
      if (out[id]) return;
      const t = j / (g.length - 1);
      out[id] = {
        x: first.x + (last.x - first.x) * t,
        y: first.y + (last.y - first.y) * t,
        w: first.w + (last.w - first.w) * t,
        h: first.h + (last.h - first.h) * t,
      };
    });
  }
  return out;
}
