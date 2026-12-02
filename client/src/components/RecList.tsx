import { useEffect, useState } from 'react';
import type { Recommendation, ScorePart } from '../../../shared/types.ts';
import { useFlip, useRoll } from '../lib/motion.ts';
import { pct, ROLE_LABEL, useApp } from '../lib/store.tsx';
import { t } from '../../../shared/i18n.ts';
import { Art, wordSize } from './Art.tsx';
import { Avatar } from './Avatar.tsx';

export type RecKind = 'pick' | 'ban' | 'threat';
export const PARTS: [ScorePart, string][] = [
  ['enemy', t('상대', 'Enemy')],
  ['map', t('맵', 'Map')],
  ['meta', t('메타', 'Meta')],
  ['synergy', t('시너지', 'Synergy')],
];
const VERB: Record<RecKind, string> = { pick: t('이 픽으로 넣기', 'Put in as my pick'), ban: t('밴에 넣기', 'Put in as a ban'), threat: t('상대 픽에 넣기', 'Put in as an enemy pick') };

export function Parts({ rec }: { rec: Recommendation }) {
  return (
    <span className="parts">
      {PARTS.filter(([p]) => rec.weights[p] > 0).map(([p, label]) => {
        const v = Math.max(-2.5, Math.min(2.5, rec.parts[p]));
        return (
          <span key={p}>
            <span className="part-label">
              {label} {Math.round(rec.weights[p] * 100)}%
            </span>
            <span className="part-bar">
              <i className={v >= 0 ? 'up' : 'down'} style={v >= 0 ? { left: '50%', width: `${v * 20}%` } : { right: '50%', width: `${-v * 20}%` }} />
            </span>
          </span>
        );
      })}
    </span>
  );
}

function Reasons({ rec }: { rec: Recommendation }) {
  return (
    <div className="reasons">
      {rec.reasons.map((x) => (
        <span key={x.text} className={`reason ${x.value > 0.005 ? 'pos' : x.value < -0.005 ? 'neg' : ''}`}>
          {x.text}
        </span>
      ))}
    </div>
  );
}

/** How ready the player's own copy of the brawler is. */
export function Ready({ rec }: { rec: Recommendation }) {
  if (!rec.ready) return null;
  return (
    <span className="ready">
      <span className="ring" style={{ '--p': rec.ready.percent } as React.CSSProperties} />
      {t(`준비 ${rec.ready.percent}%`, `Ready ${rec.ready.percent}%`)}
      {rec.ready.delta !== 0 && t(` (${rec.ready.delta > 0 ? '+' : ''}${rec.ready.delta}점)`, ` (${rec.ready.delta > 0 ? '+' : ''}${rec.ready.delta} pts)`)}
    </span>
  );
}

export function RecList({ kind, recs, onSelect }: { kind: RecKind; recs: Recommendation[]; onSelect: (key: string) => void }) {
  const { byKey, name } = useApp();
  const [open, setOpen] = useState<string | null>(null);
  useEffect(() => setOpen(null), [kind]);
  const list = useFlip<HTMLOListElement>(recs.map((r) => r.brawler).join());
  const first = recs[0];
  const score = useRoll(first?.score ?? 0);
  if (!first) return <p className="muted pad">{t('추천할 브롤러가 없어요.', 'No brawler to suggest.')}</p>;
  const ko = name(first.brawler);
  const word = wordSize(ko, 'min(58vw, 340px)', '104px');
  return (
    <>
      <article className="best" style={word}>
        <span className="best-word" aria-hidden>
          {ko}
        </span>
        <Art key={first.brawler} k={first.brawler} eager />
        <span className="best-line" aria-hidden>
          {ko}
        </span>
        <span className="best-score">{score.toFixed(0)}</span>
        <div className="best-info">
          <ul>
            {first.reasons.slice(0, 4).map((x) => (
              <li key={x.text} className={x.value > 0.005 ? 'pos' : x.value < -0.005 ? 'neg' : ''}>
                {x.text}
              </li>
            ))}
          </ul>
          <Ready rec={first} />
          {kind !== 'ban' && <Parts rec={first} />}
          <button className={`btn ${kind === 'pick' ? 'hot' : 'primary'}`} onClick={() => onSelect(first.brawler)}>
            {VERB[kind]}
          </button>
        </div>
      </article>
      <ol className="recs" ref={list}>
        {recs.slice(1).map((r) => {
          const b = byKey.get(r.brawler);
          const on = open === r.brawler;
          const bad = r.ready?.missing[0];
          return (
            <li key={r.brawler} data-flip={r.brawler}>
              <button className="rec" aria-expanded={on} onClick={() => setOpen(on ? null : r.brawler)}>
                <Avatar k={r.brawler} size={54} />
                <span>
                  <span className="rec-name">{name(r.brawler)}</span>
                  <br />
                  <span className="rec-sub">
                    {bad ?? ROLE_LABEL[b?.role ?? 'unknown']}
                    {kind === 'pick' && r.expectedWin !== undefined ? t(`, 예상 승률 ${pct(r.expectedWin, 0)}`, `, expected win ${pct(r.expectedWin, 0)}`) : t(`, 승률 ${pct(r.mapWinRate, 0)}`, `, win rate ${pct(r.mapWinRate, 0)}`)}
                  </span>
                </span>
                <span className="rec-score">{r.score.toFixed(0)}</span>
              </button>
              {on && (
                <div className="rec-more">
                  {kind !== 'ban' && <Parts rec={r} />}
                  <Reasons rec={r} />
                  <Ready rec={r} />
                  <button className="btn small-btn" onClick={() => onSelect(r.brawler)}>
                    {VERB[kind]}
                  </button>
                </div>
              )}
            </li>
          );
        })}
      </ol>
    </>
  );
}
