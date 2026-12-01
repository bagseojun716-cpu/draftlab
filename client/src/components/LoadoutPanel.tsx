import { useEffect, useState } from 'react';
import type { LoadoutAdvice, LoadoutOption } from '../../../shared/types.ts';
import { api } from '../lib/api.ts';
import { useApp } from '../lib/store.tsx';
import { sleep } from '../lib/ticker.ts';
import { Avatar } from './Avatar.tsx';

/** What to equip on the 15-second preparation screen, for the player first and then the teammates. */
export function LoadoutPanel({
  map,
  mode,
  ally,
  enemy,
  mySeat,
  urgent,
}: {
  map: string | null;
  mode: string | null;
  ally: (string | null)[];
  enemy: string[];
  mySeat: number | null;
  /** All picks are in: the preparation screen is up. */
  urgent: boolean;
}) {
  const { name } = useApp();
  const [data, setData] = useState<LoadoutAdvice[]>([]);
  const [sel, setSel] = useState<string | null>(null);
  const [error, setError] = useState('');
  const [retry, setRetry] = useState(0);
  const keys = ally.filter((k): k is string => !!k);
  const mine = mySeat !== null ? ally[mySeat] : null;
  const id = [map, mode, ...keys, '|', ...enemy].join(',');

  useEffect(() => {
    if (!keys.length) return setData([]);
    let live = true;
    api
      .loadout({ brawlers: keys, map, mode, ally: keys, enemy })
      .then((d) => live && (setData(d), setError('')))
      .catch((e) => {
        if (!live) return;
        setError(`세팅을 다시 불러오는 중… (${(e as Error).message})`);
        void sleep(1500).then(() => live && setRetry((r) => r + 1));
      });
    return () => {
      live = false;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [id, retry]);
  useEffect(() => setSel(null), [mine]);

  if (!keys.length) return null;
  const key = sel && keys.includes(sel) ? sel : (mine ?? keys[0]);
  const d = data.find((x) => x.brawler === key);
  return (
    <section className={`panel loadout${urgent ? ' urgent' : ''}`}>
      <header className="panel-head">
        <h3>추천 세팅</h3>
        {urgent && <span className="pill warn">세팅 시간</span>}
        <div className="seg push">
          {keys.map((k) => (
            <button key={k} className={k === key ? 'on' : ''} onClick={() => setSel(k)}>
              {name(k)}
              {k === mine ? ' (나)' : ''}
            </button>
          ))}
        </div>
      </header>
      {error && <p className="error small">{error}</p>}
      {d && (
        <>
          <div className="loadout-best">
            <div className="loadout-who">
              <Avatar k={key} size={48} />
              <b>{name(key)}</b>
              {mySeat === null && <span className="muted small">내 자리를 누르면 내 브롤러부터 보여줘요</span>}
            </div>
            <Best title="스타파워" o={d.sp[0]} />
            <Best title="가젯" o={d.gadget[0]} />
            <Best title="기어 1" o={d.gears[0]} gear />
            <Best title="기어 2" o={d.gears[1]} gear />
          </div>
          <div className="loadout-alt small">
            <span className="muted">다른 선택</span>
            {d.sp[1] && <Alt o={d.sp[1]} />}
            {d.gadget[1] && <Alt o={d.gadget[1]} />}
            {d.gears.slice(2, 4).map((g) => (
              <Alt key={g.name} o={g} gear />
            ))}
          </div>
          <p className="muted small">
            {d.bush ? `이 맵은 부시가 ${d.bush.level === '보통' ? '보통이에요' : d.bush.level === '많음' ? '많아요' : '적어요'} (${d.bush.percent}%). ` : ''}
            {d.sp[0] && `스타파워·가젯은 ${mix(d.sp[0])}, 기어는 ${d.gears[0] ? mix(d.gears[0]) : '자료 없음'}로 골랐어요.`}
            {d.source && (
              <>
                {' '}
                <a href={`https://www.youtube.com/watch?v=${d.source.videoId}`} target="_blank" rel="noreferrer">
                  섬원 {d.source.about} ({d.source.date})
                </a>
              </>
            )}
          </p>
          {d.notes.map((n) => (
            <p key={n} className="small warn">
              {n}
            </p>
          ))}
        </>
      )}
    </section>
  );
}

const mix = (o: LoadoutOption) =>
  [
    ['섬원', o.share.someone],
    ['brawl-up', o.share.site],
    ['맵·상대', o.share.rule],
  ]
    .filter(([, v]) => v)
    .map(([k, v]) => `${k} ${v}%`)
    .join(' + ') || '자료 없음';
const label = (o: LoadoutOption, gear?: boolean) => (gear ? `${o.label} 기어` : o.name);
function Best({ title, o, gear }: { title: string; o?: LoadoutOption; gear?: boolean }) {
  if (!o) return null;
  return (
    <div className="loadout-item">
      <span className="muted small">{gear ? title : o.label}</span>
      <b>{label(o, gear)}</b>
      <span className="small muted">{o.why.slice(0, 2).join(', ') || '맵·상대 조합 기준'}</span>
    </div>
  );
}
function Alt({ o, gear }: { o: LoadoutOption; gear?: boolean }) {
  return (
    <span className="alt">
      {gear ? label(o, true) : `${o.label} ${o.name}`}
      {o.why[0] && <span className="muted"> ({o.why[0]})</span>}
    </span>
  );
}
