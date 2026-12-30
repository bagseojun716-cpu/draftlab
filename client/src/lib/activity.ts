/** What the window over the game has just done, in plain words: the list a player can follow while it works. */
import { t } from '../../../shared/i18n.ts';
import { slotNumbers } from '../../../shared/draftOrder.ts';
import type { Board, Kind } from './board.ts';

export interface Done {
  /** For the list. */
  text: string;
  /** For the small bar. */
  short: string;
}
const line = (text: string, short = text): Done => ({ text, short });

/** What was read between two boards of the same match. */
export function noticed(a: Board, b: Board, name: (k: string) => string, mapName: (m: string) => string): Done[] {
  const out: Done[] = [];
  if (b.map && a.map !== b.map) out.push(line(t(`맵 확인: ${mapName(b.map)}`, `Map: ${mapName(b.map)}`), mapName(b.map)));
  if (b.read.first && a.read.first !== b.read.first) out.push(line(b.firstPick === 'ally' ? t('우리 팀이 먼저 골라요', 'We pick first') : t('상대 팀이 먼저 골라요', 'The enemy picks first'), b.firstPick === 'ally' ? t('우리 선픽', 'We go first') : t('상대 선픽', 'Enemy first')));
  if (b.mySeat !== null && a.mySeat !== b.mySeat) {
    const n = slotNumbers(b.firstPick).ally[b.mySeat];
    out.push(line(t(`내 자리 확인: ${n}번째 픽`, `My seat: pick ${n}`), t(`나는 ${n}픽`, `I pick no. ${n}`)));
  }
  // Teammates swapped: the same brawlers on other cards of ours.
  const moved = b.ally.flatMap((k, i) => (k && a.ally[i] && a.ally[i] !== k && a.ally.includes(k) ? [i] : []));
  const swap = moved.length >= 2;
  if (swap) {
    const me = b.mySeat !== null && moved.includes(b.mySeat) ? b.ally[b.mySeat] : null;
    out.push(me ? line(t(`픽 교환: 이제 내 브롤러는 ${name(me)}`, `Swapped: I play ${name(me)} now`), t(`나는 ${name(me)}`, `I play ${name(me)}`)) : line(t('팀원끼리 픽을 교환했어요', 'Teammates swapped their picks'), t('팀원 픽 교환', 'Team swap')));
  }
  const read = (kind: Kind, i: number, k: string) => {
    if (kind === 'bans') return i < 3 ? t(`우리 밴: ${name(k)}`, `Our ban: ${name(k)}`) : t(`상대 밴: ${name(k)}`, `Enemy ban: ${name(k)}`);
    return kind === 'ally' ? t(`우리 픽: ${name(k)}`, `Our pick: ${name(k)}`) : t(`상대 픽: ${name(k)}`, `Enemy pick: ${name(k)}`);
  };
  for (const kind of ['bans', 'enemy', 'ally'] as const)
    b[kind].forEach((k, i) => {
      if (k && a[kind][i] !== k && !(swap && kind === 'ally' && moved.includes(i))) out.push(line(read(kind, i, k)));
    });
  return out;
}

/** "3초 전" */
export const since = (ms: number): string => {
  const s = Math.round(ms / 1000);
  return s < 2 ? t('방금', 'now') : s < 60 ? t(`${s}초 전`, `${s} s ago`) : t(`${Math.floor(s / 60)}분 전`, `${Math.floor(s / 60)} min ago`);
};
