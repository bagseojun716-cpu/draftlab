import type { DraftAnalysis } from '../../../shared/types.ts';
import type { Board } from '../lib/board.ts';
import { compact, steps, TURN_OF } from '../lib/board.ts';
import type { Slot } from '../lib/useDraft.ts';
import { pct, useApp } from '../lib/store.tsx';
import { Avatar } from './Avatar.tsx';

const X = (n: number) => 62 + (n - 1) * 95.2;
const Y = { enemy: 76, ally: 160 } as const;

/** One line that runs through the six picks in the order they are made, crossing between the two teams. */
function path(points: [number, number][]): string {
  return points
    .map(([x, y], i) => {
      if (!i) return `M${x} ${y}`;
      const [px, py] = points[i - 1];
      const mid = (px + x) / 2;
      return py === y ? `L${x} ${y}` : `C${mid} ${py} ${mid} ${y} ${x} ${y}`;
    })
    .join('');
}

/** What the player should know about the turn, in one line. */
export function turnLine(board: Board, done: boolean, banPhase: boolean, name: (k: string) => string): { text: string; mine: boolean } {
  const { list, now } = steps(board);
  if (done) return { text: '픽이 끝났어요. 세팅을 확인하세요.', mine: false };
  if (banPhase) return { text: `밴 ${compact(board.bans).length}/6`, mine: false };
  const mine = list.find((s) => s.side === 'ally' && s.i === board.mySeat);
  if (mine && now.includes(mine.n)) {
    const after = list.filter((s) => s.n > mine.n && s.side === 'enemy' && TURN_OF[s.n - 1] !== TURN_OF[mine.n - 1]).length;
    return { text: after ? `내 차례! 뒤에 상대 ${after}명이 남았어요.` : '내 차례! 마지막이라 카운터가 없어요.', mine: true };
  }
  const left = mine && !mine.key ? list.filter((s) => s.n < mine.n && !s.key).length : 0;
  const who = list.find((s) => s.n === now[0])?.side === 'ally' ? '우리 팀' : '상대 팀';
  if (mine?.key) return { text: `${who} 차례. 내 픽은 ${name(mine.key)}.`, mine: false };
  return { text: left ? `${who} 차례. 내 차례까지 ${left}픽 남았어요.` : `${who} 차례`, mine: false };
}

export function Snake({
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
  const { list, now } = steps(board);
  const points = list.map((s): [number, number] => [X(s.n), Y[s.side]]);
  // The line is drawn as far as picks have been made without a gap.
  const made = list.findIndex((s) => !s.key);
  const drawn = made < 0 ? 6 : made;
  const line = turnLine(board, done, banPhase, name);
  const win = analysis?.winProbability ?? 0.5;
  const ban = (i: number) => {
    const k = board.bans[i];
    const on = active?.kind === 'bans' && active.i === i;
    return (
      <button key={i} className={`ban-slot${k ? ' filled' : ''}${on ? ' active' : ''}`} onClick={() => onSlot({ kind: 'bans', i })} aria-label={k ? `밴 ${name(k)}` : `${i < 3 ? '우리' : '상대'} 밴 ${(i % 3) + 1}`}>
        {k ? <Avatar k={k} size={44} struck /> : '밴'}
      </button>
    );
  };
  return (
    <section className="panel snake">
      <div className="snake-top">
        <p className={`turn-line${line.mine ? ' mine' : ''}`}>{line.text}</p>
        <span className="snake-key">
          <span className="enemy">위 상대 팀</span>
          <span className="ally">아래 우리 팀</span>
        </span>
      </div>
      <div className="snake-field">
        <svg viewBox="0 0 600 236" aria-hidden>
          <path className="snake-line" d={path(points)} />
          {drawn > 1 && <path className="snake-done" d={path(points.slice(0, drawn))} />}
        </svg>
        {list.map((s) => {
          const me = s.side === 'ally' && s.i === board.mySeat;
          const wish = s.side === 'ally' && !s.key ? wishes[s.i] : null;
          const on = active?.kind === s.side && active.i === s.i;
          const cls = ['node', s.side, now.includes(s.n) && 'now', on && 'active'].filter(Boolean).join(' ');
          const label = s.key ? name(s.key) : wish ? `${name(wish)}?` : '';
          return (
            <button key={s.n} className={cls} style={{ left: `${X(s.n) / 6}%`, top: `${(Y[s.side] / 236) * 100}%` }} onClick={() => onSlot({ kind: s.side, i: s.i })} aria-label={`${s.n}번째 픽 ${s.side === 'ally' ? '우리 팀' : '상대 팀'} ${label}`}>
              {s.key ? <Avatar k={s.key} size={64} /> : wish ? <Avatar k={wish} size={64} dim /> : <span className="node-empty">+</span>}
              <span className="node-no">{s.n}</span>
              <span className="node-name">
                {me && <span className="me">나</span>} {label}
              </span>
            </button>
          );
        })}
      </div>
      <div className="snake-foot">
        <div className="bans-row">
          {[0, 1, 2].map(ban)}
          <span className="ban-gap" />
          {[3, 4, 5].map(ban)}
        </div>
        {analysis && board.ally.some(Boolean) && board.enemy.some(Boolean) && (
          <div className="win">
            <div className="win-head">
              <span className="win-num">{pct(win, 0)}</span>
              <span className="muted small">우리 팀 예상 승률</span>
            </div>
            <div className="win-bar">
              <span style={{ width: `${win * 100}%` }} />
            </div>
            <div className="win-parts">
              {analysis.winBreakdown.map((p) => (
                <span key={p.label}>
                  {p.label} {p.value >= 0 ? '+' : ''}
                  {(p.value * 25).toFixed(1)}%p
                </span>
              ))}
            </div>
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
      </div>
    </section>
  );
}
