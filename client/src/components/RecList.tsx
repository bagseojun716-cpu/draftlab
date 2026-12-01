import { useEffect, useState } from 'react';
import type { Recommendation, ScorePart } from '../../../shared/types.ts';
import { pct, ROLE_LABEL, useApp } from '../lib/store.tsx';
import { Avatar } from './Avatar.tsx';

export type RecKind = 'pick' | 'ban' | 'threat';
export const PARTS: [ScorePart, string][] = [
  ['enemy', '상대'],
  ['map', '맵'],
  ['meta', '메타'],
  ['synergy', '시너지'],
];
const VERB: Record<RecKind, string> = { pick: '우리 픽에 넣기', ban: '밴에 넣기', threat: '상대 픽에 넣기' };

export function RecList({ kind, recs, onSelect }: { kind: RecKind; recs: Recommendation[]; onSelect: (key: string) => void }) {
  const { byKey } = useApp();
  const [open, setOpen] = useState<string | null>(null);
  useEffect(() => setOpen(null), [kind]);
  if (!recs.length) return <p className="muted pad">추천할 브롤러가 없어요.</p>;
  return (
    <ol className="recs">
      {recs.map((r, i) => {
        const b = byKey.get(r.brawler);
        const on = open === r.brawler;
        return (
          <li key={r.brawler}>
            <button className="rec" aria-expanded={on} onClick={() => setOpen(on ? null : r.brawler)}>
              <span className="rank">{i + 1}</span>
              <Avatar k={r.brawler} size={50} />
              <span>
                <span className="rec-title">
                  <span className="rec-name">{b?.ko ?? r.brawler}</span>
                  <span className="muted small">
                    {ROLE_LABEL[b?.role ?? 'unknown']}
                    {kind === 'pick' && r.expectedWin !== undefined ? `, 예상 승률 ${pct(r.expectedWin, 0)}` : `, 승률 ${pct(r.mapWinRate, 0)}`}
                  </span>
                </span>
                {kind === 'ban' ? (
                  <span className="muted small">{r.reasons.slice(0, 2).map((x) => x.text).join(', ')}</span>
                ) : (
                  <span className="parts">
                    {PARTS.filter(([p]) => r.weights[p] > 0).map(([p, label]) => {
                      const v = Math.max(-2.5, Math.min(2.5, r.parts[p]));
                      return (
                        <span key={p}>
                          <span className="part-label">
                            {label} {Math.round(r.weights[p] * 100)}%
                          </span>
                          <span className="part-bar">
                            <i className={v >= 0 ? 'up' : 'down'} style={v >= 0 ? { left: '50%', width: `${v * 20}%` } : { right: '50%', width: `${-v * 20}%` }} />
                          </span>
                        </span>
                      );
                    })}
                  </span>
                )}
              </span>
              <span className="rec-score">{r.score.toFixed(0)}</span>
            </button>
            {on && (
              <div className="rec-more">
                <div className="reasons">
                  {r.reasons.map((x) => (
                    <span key={x.text} className={`reason ${x.value > 0.005 ? 'pos' : x.value < -0.005 ? 'neg' : ''}`}>
                      {x.text}
                    </span>
                  ))}
                </div>
                <div>
                  <button className="btn small-btn" onClick={() => onSelect(r.brawler)}>
                    {VERB[kind]}
                  </button>
                </div>
              </div>
            )}
          </li>
        );
      })}
    </ol>
  );
}
