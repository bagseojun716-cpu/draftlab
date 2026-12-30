import { useEffect, useState } from 'react';
import type { Recommendation, ScorePart } from '../../../shared/types.ts';
import { useFlip, useRoll } from '../lib/motion.ts';
import { pct, ROLE_LABEL, useApp } from '../lib/store.tsx';
import { t } from '../../../shared/i18n.ts';
import { Art, wordSize } from './Art.tsx';
import { Avatar } from './Avatar.tsx';
import { Diverge } from './Charts.tsx';

export type RecKind = 'pick' | 'ban' | 'threat';
export const PARTS: [ScorePart, string][] = [
  ['enemy', t('상대', 'Enemy')],
  ['map', t('맵', 'Map')],
  ['meta', t('메타', 'Meta')],
  ['synergy', t('시너지', 'Synergy')],
];
const VERB: Record<RecKind, string> = { pick: t('이 픽으로 넣기', 'Put in as my pick'), ban: t('밴에 넣기', 'Put in as a ban'), threat: t('상대 픽에 넣기', 'Put in as an enemy pick') };

/**
 * Where the score comes from: each part's points above or below an average pick (50), the way the engine adds them
 * (22 points per standard deviation, times the part's weight), and the owned-collection points last.
 */
export function Parts({ rec }: { rec: Recommendation }) {
  const rows = PARTS.filter(([p]) => rec.weights[p] > 0).map(([p, label]) => ({
    key: p as string,
    label: `${label} ${Math.round(rec.weights[p] * 100)}%`,
    pts: 22 * rec.weights[p] * Math.max(-2.5, Math.min(2.5, rec.parts[p])),
  }));
  if (rec.ready?.delta) rows.push({ key: 'ready', label: t('보유 상태', 'Owned parts'), pts: rec.ready.delta });
  const fmt = (v: number) => t(`${v >= 0 ? '+' : ''}${v.toFixed(1)}점`, `${v >= 0 ? '+' : ''}${v.toFixed(1)} pts`);
  return (
    <div className="parts">
      {rows.map((r) => (
        <div key={r.key} className="part-row">
          <span className="part-label">{r.label}</span>
          <Diverge value={r.pts} max={14} label={fmt(r.pts)} name={r.label} />
        </div>
      ))}
      <span className="part-note">{t('평균 픽(50점)에서 더하고 뺀 점수', 'Points above or below an average pick (50)')}</span>
    </div>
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
  if (rec.ready.lent) return <span className="ready">{t('이번 시즌 무료 만렙', 'Free at power 11 this season')}</span>;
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
          const bad = r.ready?.lent ? t('이번 시즌 무료 만렙', 'Free at power 11 this season') : r.ready?.missing[0];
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
