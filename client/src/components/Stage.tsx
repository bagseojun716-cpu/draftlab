import { slotNumbers } from '../../../shared/draftOrder.ts';
import type { DraftAnalysis } from '../../../shared/types.ts';
import { type Board, compact, steps, TURN_OF } from '../lib/board.ts';
import { useRoll } from '../lib/motion.ts';
import { pct, useApp } from '../lib/store.tsx';
import type { Slot } from '../lib/useDraft.ts';
import { Art } from './Art.tsx';
import { Avatar } from './Avatar.tsx';

/** What the player should know about the turn, in one line. */
export function turnLine(board: Board, done: boolean, banPhase: boolean, name: (k: string) => string): { text: string; mine: boolean } {
  const { list, now } = steps(board);
  if (done) return { text: '픽이 끝났어요', mine: false };
  if (banPhase) return { text: `밴 ${compact(board.bans).length}/6`, mine: false };
  const mine = list.find((s) => s.side === 'ally' && s.i === board.mySeat);
  if (mine && now.includes(mine.n)) {
    const after = list.filter((s) => s.n > mine.n && s.side === 'enemy' && TURN_OF[s.n - 1] !== TURN_OF[mine.n - 1]).length;
    return { text: after ? `내 차례, 뒤에 상대 ${after}명` : '내 차례, 마지막이라 카운터 없음', mine: true };
  }
  const who = list.find((s) => s.n === now[0])?.side === 'ally' ? '우리 팀' : '상대 팀';
  if (mine?.key) return { text: `${who} 차례, 내 픽은 ${name(mine.key)}`, mine: false };
  const left = mine && !mine.key ? list.filter((s) => s.n < mine.n && !s.key).length : 0;
  return { text: left ? `${who} 차례, ${left}픽 뒤에 나` : `${who} 차례`, mine: false };
}

/** Both teams facing each other, with the pick numbers on the seats and the outlook between them. */
export function Stage({
  board,
  analysis,
  wishes,
  done,
  banPhase,
  active,
  onSlot,
}: {
  board: Board;
  analysis: DraftAnalysis | null;
  wishes: (string | null)[];
  done: boolean;
  banPhase: boolean;
  active: Slot | null;
  onSlot: (s: Slot) => void;
}) {
  const { name } = useApp();
  const { now } = steps(board);
  const nums = slotNumbers(board.firstPick);
  const line = turnLine(board, done, banPhase, name);
  const win = useRoll(analysis?.winProbability ?? 0.5);
  const both = board.ally.some(Boolean) && board.enemy.some(Boolean);

  const seat = (side: 'ally' | 'enemy', i: number) => {
    const k = board[side][i];
    const wish = side === 'ally' && !k ? wishes[i] : null;
    const mine = side === 'ally' && board.mySeat === i;
    const n = nums[side][i];
    const on = active?.kind === side && active.i === i;
    const cls = ['seat', side, now.includes(n) && 'now', mine && 'mine', on && 'active'].filter(Boolean).join(' ');
    return (
      <button key={i} className={cls} onClick={() => onSlot({ kind: side, i })} aria-label={`${n}번째 픽, ${side === 'ally' ? '우리' : '상대'} 팀${k ? `, ${name(k)}` : ''}`}>
        <span className="seat-no">{n}</span>
        {k ? <Art key={k} k={k} /> : wish ? <Art key={wish} k={wish} className="wish" /> : null}
        {mine && <span className="seat-me">나</span>}
        <span className="seat-name">{k ? name(k) : wish ? `${name(wish)}?` : ''}</span>
      </button>
    );
  };
  const ban = (i: number) => {
    const k = board.bans[i];
    return (
      <button key={i} className={`ban${active?.kind === 'bans' && active.i === i ? ' active' : ''}`} onClick={() => onSlot({ kind: 'bans', i })} aria-label={k ? `밴 ${name(k)}` : `${i < 3 ? '우리' : '상대'} 밴 ${(i % 3) + 1}`}>
        {k ? <Avatar k={k} size={50} struck /> : '밴'}
      </button>
    );
  };
  return (
    <section className="stage">
      <div className="team">{[0, 1, 2].map((i) => seat('enemy', i))}</div>
      <div className="between">
        <p className={`turn${line.mine ? ' mine' : ''}`}>{line.text}</p>
        {both && (
          <div className="win">
            <span className="win-num">{pct(win, 0)}</span>
            <small>우리 팀 예상 승률</small>
          </div>
        )}
      </div>
      <div className="team">{[0, 1, 2].map((i) => seat('ally', i))}</div>
      <div className="bans">
        {[0, 1, 2].map(ban)}
        <span className="ban-gap" />
        {[3, 4, 5].map(ban)}
      </div>
      {both && analysis && (
        <div className="win-parts">
          {analysis.winBreakdown.map((p) => (
            <span key={p.label}>
              {p.label} {p.value >= 0 ? '+' : ''}
              {(p.value * 25).toFixed(1)}%p
            </span>
          ))}
        </div>
      )}
      {analysis && analysis.notes.length > 0 && (
        <ul className="notes">
          {analysis.notes.map((n) => (
            <li key={n.text} className={n.level}>
              {n.text}
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}
