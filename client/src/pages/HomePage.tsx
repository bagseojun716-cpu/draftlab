import { useEffect, useState } from 'react';
import type { DraftAnalysis } from '../../../shared/types.ts';
import { Art, wordSize } from '../components/Art.tsx';
import { StartCard } from '../components/StartCard.tsx';
import { api } from '../lib/api.ts';
import { useLean } from '../lib/motion.ts';
import { pct, useApp } from '../lib/store.tsx';

const FREE = { mode: null, map: null, phase: 'pick' as const, firstPick: 'ally' as const, bans: [], ally: [], enemy: [] };

/** The strongest brawler right now, from the player's own collection when it is known. */
export function HomePage() {
  const { roster, name, inventory, mains } = useApp();
  const [a, setA] = useState<DraftAnalysis | null>(null);
  const lean = useLean<HTMLElement>();
  useEffect(() => {
    if (!roster.length) return;
    let on = true;
    api
      .analyze(FREE, mains, inventory)
      .then((x) => on && setA(x))
      .catch(() => {});
    return () => {
      on = false;
    };
  }, [roster, inventory, mains]);
  const top = a?.pickRecs[0];
  const word = top ? name(top.brawler) : '';
  const ready = inventory ? Object.values(inventory.brawlers).filter((b) => b.power >= 11).length : 0;
  return (
    <div className="page">
      <section className="hero" ref={lean} style={wordSize(word, '(100vw - 40px)', 'min(62vw, 340px)')}>
        <p className="hero-kicker">{inventory ? '내 브롤러 중 지금 1위' : '지금 메타 1위'}</p>
        {top && (
          <>
            <span className="hero-word" data-lean="-0.6" aria-hidden>
              {word}
            </span>
            <span data-lean="1.4" style={{ position: 'absolute', inset: 0 }}>
              <Art key={top.brawler} k={top.brawler} eager />
            </span>
            <span className="hero-line" data-lean="-0.6" aria-hidden>
              {word}
            </span>
            <div className="hero-text">
              <ul>
                {top.reasons.slice(0, 3).map((r) => (
                  <li key={r.text}>{r.text}</li>
                ))}
              </ul>
              <p className="hero-num">
                {top.score.toFixed(0)}
                <small>점</small>
              </p>
            </div>
          </>
        )}
      </section>

      <StartCard hasCollection={!!inventory} />

      {a && (
        <section>
          <h2>{inventory ? '내가 고르기 좋은 픽' : '지금 강한 픽'}</h2>
          <div className="strip">
            {a.pickRecs.slice(1, 10).map((r, i) => (
              <a key={r.brawler} className="poster" href="#draft" style={{ textDecoration: 'none' }}>
                <span className="poster-rank">{i + 2}</span>
                <Art k={r.brawler} />
                <span className="poster-name">{name(r.brawler)}</span>
                <span className="poster-sub">
                  {r.ready ? `준비 ${r.ready.percent}%` : `승률 ${pct(r.mapWinRate, 0)}`}, {r.score.toFixed(0)}점
                </span>
              </a>
            ))}
          </div>
        </section>
      )}

      <section className="account panel">
        {inventory ? (
          <>
            <h2>{inventory.name || '내 브롤러'}</h2>
            <p className="muted">
              브롤러 {Object.keys(inventory.brawlers).length}명 중 파워 11이 {ready}명이에요. 없는 스타파워·가젯·기어·하이퍼차지·버피는 추천에서 감안해요.
            </p>
          </>
        ) : (
          <>
            <h2>내 브롤러로 추천받기</h2>
            <p className="muted">가진 브롤러와 빠진 스타파워·가젯·기어·하이퍼차지·버피를 추천에 반영해요.</p>
          </>
        )}
        <a className="btn primary" href="#mine">
          {inventory ? '내 브롤러 보기' : '불러오기'}
        </a>
      </section>
    </div>
  );
}
