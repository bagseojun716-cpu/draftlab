/** Turns screen frames into draft snapshots. Shared by the page (share, phone over USB/Wi-Fi) and the phone app's overlay. */
import type { LocalHit, Snapshot } from './board.ts';
import { checkDraftScreen, type DraftCheck } from './draftScreen.ts';
import { type MapRead, readMapName } from './mapTitle.ts';
import { type OrderRead, readOrder } from './pickOrder.ts';
import { type Calibration, type FrameSource, frameSize, loadCalibration, prepareFrame, type Recognizer, type SlotResult } from './recognizer.ts';

/** Live readings must stay the same this long (and for two frames) before they count. */
const SETTLE_MS = 600;
/** The map title, the order and the seat may be unreadable for a moment (an effect passes over them) without starting anew. */
const PATIENCE_MS = 3000;

export interface FrameRead {
  /** false: lobby, battle or another app. */
  draft: boolean;
  /** What the check for the draft screen found. */
  look: DraftCheck;
  snapshot: Snapshot | null;
  results: SlotResult[];
  thumb: (id: string, size?: number) => string;
  map: MapRead | null;
  order: OrderRead | null;
  ms: number;
}

export class FrameReader {
  private stable = new Map<string, { key: string | null; n: number; at: number; seen: number }>();
  calib: Calibration | null = null;

  constructor(private recognizer: Recognizer) {}

  /** Forgets half-confirmed readings, e.g. when the source changes. */
  clear() {
    this.stable.clear();
  }

  read(raw: FrameSource, opts: { live: boolean; requireLock?: boolean; draftOnly?: boolean }): FrameRead | null {
    const { live, requireLock = true, draftOnly = true } = opts;
    if (!frameSize(raw).w || !frameSize(raw).h) return null;
    const t0 = performance.now();
    const src = prepareFrame(raw);
    const { w, h } = frameSize(src);
    const look = checkDraftScreen(src);
    let map: MapRead | null = null;
    // Something over the "VS" or a card: most of the left panel is there, so a map name in the title settles it.
    const isDraft = !draftOnly || look.ok || (look.blue >= 3 && look.red >= 5 && !!(map = readMapName(src)).map);
    if (!isDraft) {
      this.stable.clear();
      return { draft: false, look, snapshot: null, results: [], thumb: () => '', map: null, order: null, ms: performance.now() - t0 };
    }
    if (!this.calib || Math.abs(this.calib.aspect - w / h) >= 0.03) this.calib = loadCalibration(w / h, w, h)!;
    const c = this.calib;
    const results = this.recognizer.recognize(src, c);

    /** A value only counts once live frames agree on it for a moment. */
    const settled = (id: string, value: string | null, sure = false, patient = false): boolean => {
      const prev = this.stable.get(id);
      if (patient && value === null && prev && performance.now() - prev.seen < PATIENCE_MS) return false;
      const same = value !== null && prev?.key === value;
      const now = { key: value, n: same ? prev.n + 1 : value === null ? 0 : 1, at: same ? prev.at : performance.now(), seen: performance.now() };
      this.stable.set(id, now);
      return value !== null && (!live || sure || (now.n >= 2 && performance.now() - now.at >= SETTLE_MS));
    };
    const final = (r: SlotResult) => r.locked || (!!r.key && (!requireLock || r.locked === undefined));
    const hits: LocalHit[] = [];
    const wishes: (string | null)[] = [null, null, null];
    for (const r of results) {
      const key = r.key && (!requireLock || r.locked !== false) ? r.key : null;
      // The last pick is on screen only briefly, so a clear, locked read is taken at once.
      const sure = r.locked === true && r.score >= 0.8 && r.score - r.secondScore >= 0.12;
      if (settled(r.slot.id, key, sure)) hits.push({ kind: r.slot.kind, i: r.slot.i, key: key! });
      if (r.slot.kind === 'ally' && r.key && r.locked === false) wishes[r.slot.i] = r.key;
    }
    map ??= readMapName(src);
    const order = readOrder(src);
    const snapshot: Snapshot = {
      hits,
      wishes,
      map: settled('map', map.map, false, true) ? map.map : null,
      mode: settled('mode', map.mode, false, true) ? map.mode : null,
      firstPick: settled('first', order.firstPick, false, true) ? order.firstPick : null,
      mySeat: settled('seat', order.mySeat === null ? null : String(order.mySeat), false, true) ? order.mySeat : null,
      lockedPicks: results.filter((r) => r.slot.kind !== 'bans' && final(r)).length,
      lockedBans: results.filter((r) => r.slot.kind === 'bans' && final(r)).length,
      bansOver: results.some((r) => r.slot.kind === 'bans' && r.slot.i >= 3 && r.locked),
      still: !live,
    };
    return { draft: true, look, snapshot, results, thumb: (id, size = 64) => this.recognizer.crop(src, c.boxes[id], size), map, order, ms: performance.now() - t0 };
  }
}
