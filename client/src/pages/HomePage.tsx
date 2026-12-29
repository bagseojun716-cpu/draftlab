import { type FormEvent, useEffect, useState } from 'react';
import { t } from '../../../shared/i18n.ts';
import type { DraftAnalysis, Status } from '../../../shared/types.ts';
import { ago } from '../App.tsx';
import { Art, wordSize } from '../components/Art.tsx';
import { Meter, Stat } from '../components/Charts.tsx';
import { Core } from '../components/Core.tsx';
import { AppLink, useNative } from '../components/StartCard.tsx';
import { useAi } from '../lib/ai.ts';
import { api } from '../lib/api.ts';
import { askHref } from '../lib/dapty.ts';
import { native } from '../lib/native.ts';
import { useLean } from '../lib/motion.ts';
import { pct, useApp } from '../lib/store.tsx';

const FREE = { mode: null, map: null, phase: 'pick' as const, firstPick: 'ally' as const, bans: [], ally: [], enemy: [] };

/** Games behind a win rate before it is shown as one: a brawler just released has none, and 50% would be made up. */
const ENOUGH = 30;

/** The strongest brawler right now, from the player's own collection when it is known, and Dapty ready to be asked. */
export function HomePage({ status }: { status: Status | null }) {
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
    <div className="page home">
      <section className="hero" ref={lean} style={wordSize(word, '(100vw - 40px)', '108px')}>
        <Projector />
        {top && (
          <>
            <div className="hero-head">
              <p className="hero-kicker">{inventory ? t('내 브롤러 중 지금 1위', 'Best of my brawlers now') : t('지금 메타 1위', 'Best in the meta now')}</p>
              <h1 className="hero-name holo">{word}</h1>
            </div>
            <span className="hero-figure" data-lean="1.4">
              <Art key={top.brawler} k={top.brawler} eager />
            </span>
            <dl className="hero-read">
              <div>
                <dt>{t('추천 점수', 'Score')}</dt>
                <dd>{top.score.toFixed(0)}</dd>
              </div>
              {top.sample >= ENOUGH && (
                <div>
                  <dt>{t('승률', 'Win rate')}</dt>
                  <dd>{pct(top.mapWinRate)}</dd>
                </div>
              )}
              <div>
                <dt>{t('통산', 'Games')}</dt>
                <dd>{top.sample.toLocaleString()}</dd>
              </div>
            </dl>
          </>
        )}
        <StartButton />
      </section>

      <Console known={!!inventory} />

      {a && (
        <section className="home-next">
          <h2>{inventory ? t('내가 고르기 좋은 픽', 'Good picks for me') : t('지금 강한 픽', 'Strong picks now')}</h2>
          <div className="strip">
            {a.pickRecs.slice(1, 10).map((r, i) => (
              <a key={r.brawler} className="poster" href={askHref(t(`${name(r.brawler)} 어때?`, `How is ${name(r.brawler)}?`))}>
                <span className="poster-rank">{i + 2}</span>
                <Art k={r.brawler} />
                <span className="poster-name">{name(r.brawler)}</span>
                <Meter value={r.score / 100} name={t(`${r.score.toFixed(0)}점 / 100`, `${r.score.toFixed(0)} of 100 points`)} />
                <span className="poster-sub">
                  {r.ready ? t(`준비 ${r.ready.percent}%`, `Ready ${r.ready.percent}%`) : r.sample >= ENOUGH ? t(`승률 ${pct(r.mapWinRate, 0)}`, `Win rate ${pct(r.mapWinRate, 0)}`) : t('경기 적음', 'Few games')}, {t(`${r.score.toFixed(0)}점`, `${r.score.toFixed(0)} pts`)}
                </span>
              </a>
            ))}
          </div>
        </section>
      )}

      {status && <DataTiles status={status} />}

      {!native() && (
        <section className="panel account-card">
          <h2>{inventory ? inventory.name || t('내 브롤러', 'My brawlers') : t('내 브롤러로 추천받기', 'Advice for my own brawlers')}</h2>
          <p className="muted">
            {inventory
              ? t(
                  `브롤러 ${Object.keys(inventory.brawlers).length}명 중 파워 11이 ${ready}명이에요. 없는 스타파워·가젯·기어·하이퍼차지·버피는 추천에서 감안해요.`,
                  `${ready} of your ${Object.keys(inventory.brawlers).length} brawlers are at power 11. Missing star powers, gadgets, gears, hypercharges and buffies count in the advice.`,
                )
              : t('가진 브롤러와 빠진 스타파워·가젯·기어·하이퍼차지·버피를 추천에 반영해요.', 'The brawlers you own, and the star powers, gadgets, gears, hypercharges and buffies you lack, count in the advice.')}
          </p>
          <a className="btn primary" href="#profile">
            {inventory ? t('내 브롤러 보기', 'See my brawlers') : t('불러오기', 'Load them')}
          </a>
        </section>
      )}
      {!native() && <AppLink />}
    </div>
  );
}

/** The one thing to do here: the draft. In the app it starts at once when everything it needs is allowed. */
function StartButton() {
  const { st } = useNative();
  const n = native();
  if (n && st?.overlayAllowed && !st.running)
    return (
      <button className="btn hot holo" onClick={() => n.start()}>
        {t('게임 위에서 시작', 'Start over the game')}
      </button>
    );
  return (
    <a className="btn hot holo" href="#draft">
      {st?.running ? t('게임 화면을 읽는 중', 'Reading the game screen') : t('드래프트 시작', 'Start a draft')}
    </a>
  );
}

/** The plate the brawler is projected from: rings lying on the floor and the light that rises from them. */
function Projector() {
  return (
    <div className="projector" aria-hidden>
      <span className="projector-beam" />
      <svg viewBox="0 0 400 120">
        <ellipse className="p1" cx="200" cy="60" rx="192" ry="54" pathLength="180" />
        <ellipse className="p2" cx="200" cy="60" rx="150" ry="41" pathLength="100" />
        <ellipse className="p3" cx="200" cy="60" rx="104" ry="28" pathLength="100" />
      </svg>
    </div>
  );
}

/** Dapty on the first screen: type a question or take one of the ready ones. */
function Console({ known }: { known: boolean }) {
  const ai = useAi();
  const [q, setQ] = useState('');
  const questions = known
    ? [t('내 계정 분석해줘', 'Review my account'), t('다음 만렙 누구부터?', 'Who should I max next?'), t('코인 5000으로 뭐 할까?', 'What should I do with 5000 coins?')]
    : [t('요즘 누가 강해?', 'Who is strong now?'), t('만렙까지 얼마 들어?', 'How much does power 11 cost?')];
  const send = (e: FormEvent) => {
    e.preventDefault();
    if (q.trim()) location.hash = askHref(q.trim(), true);
  };
  return (
    <section className="console">
      <Core size={92} />
      <div className="console-text">
        <h2>{t('무엇을 도와드릴까요?', 'What can I do for you?')}</h2>
        <p className="muted small">{ai.on ? t('댑티 AI가 답해요. 틀릴 수 있어요.', 'Dapty’s AI answers, and can be wrong.') : t('키울 브롤러와 코인 쓸 곳을 댑티가 알려줘요.', 'Dapty knows whom to raise and where coins go.')}</p>
      </div>
      <form className="dapty-ask" onSubmit={send}>
        <input value={q} onChange={(e) => setQ(e.target.value)} maxLength={300} enterKeyHint="send" autoComplete="off" aria-label={t('댑티에게 물어보기', 'Ask Dapty')} placeholder={t('댑티에게 물어보기', 'Ask Dapty')} />
        <button type="submit" className="holo" disabled={!q.trim()} aria-label={t('보내기', 'Send')}>
          <svg viewBox="0 0 24 24" aria-hidden>
            <path fill="none" stroke="currentColor" strokeWidth="2.4" strokeLinecap="round" strokeLinejoin="round" d="M12 19V5M5.5 11.5 12 5l6.5 6.5" />
          </svg>
        </button>
      </form>
      <div className="chips">
        {questions.map((x) => (
          <a key={x} className="chip" href={askHref(x)}>
            {x}
          </a>
        ))}
      </div>
    </section>
  );
}

/** What the advice stands on today: how many matches, how often the model guesses the winner, how fresh it is. */
function DataTiles({ status }: { status: Status }) {
  const { data: d, model: m } = status;
  return (
    <section className="stats home-stats" aria-label={t('오늘의 자료', 'Data today')}>
      <Stat label={t('분석한 경쟁전', 'Ranked matches analysed')} value={d.windowMatches.toLocaleString()} note={t(`최근 ${d.windowDays}일`, `last ${d.windowDays} days`)} />
      <Stat
        label={t('승패 적중률', 'Winner guessed right')}
        value={m.calibrated && m.accuracy != null ? `${(m.accuracy * 100).toFixed(1)}%` : '-'}
        note={m.calibrated ? t(`최신 ${m.holdout.toLocaleString()}판으로 검증`, `tested on the newest ${m.holdout.toLocaleString()}`) : t('경기가 더 모이면 검증해요', 'tested once more matches are in')}
        focus={m.calibrated}
      />
      <Stat label={t('가장 최근 경기', 'Newest match')} value={ago(d.newestMatch)} />
    </section>
  );
}
