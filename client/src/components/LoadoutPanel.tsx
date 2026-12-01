import { useEffect, useState } from 'react';
import type { LoadoutAdvice, LoadoutOption } from '../../../shared/types.ts';
import { api } from '../lib/api.ts';
import { useApp } from '../lib/store.tsx';
import { sleep } from '../lib/ticker.ts';
import { Art } from './Art.tsx';
import { Avatar } from './Avatar.tsx';

/** The advice for the picked teammates; the player's own brawler only gets parts the player owns. */
export function useLoadout(map: string | null, mode: string | null, ally: (string | null)[], enemy: string[], mySeat: number | null) {
  const { inventory } = useApp();
  const [data, setData] = useState<LoadoutAdvice[]>([]);
  const [error, setError] = useState('');
  const [retry, setRetry] = useState(0);
  const keys = ally.filter((k): k is string => !!k);
  const mine = mySeat !== null ? ally[mySeat] : null;
  const id = [map, mode, ...keys, '|', ...enemy, mine].join();
  useEffect(() => {
    if (!keys.length) return setData([]);
    let live = true;
    api
      .loadout({ brawlers: keys, map, mode, ally: keys, enemy, mine, inventory })
      .then((d) => {
        if (!live) return;
        setData(d);
        setError('');
      })
      .catch((e) => {
        if (!live) return;
        setError(`세팅을 다시 불러오는 중… (${(e as Error).message})`);
        void sleep(1500).then(() => live && setRetry((r) => r + 1));
      });
    return () => {
      live = false;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [id, retry, inventory]);
  return { data, error, keys, mine };
}

export function LoadoutPanel({ map, mode, ally, enemy, mySeat }: { map: string | null; mode: string | null; ally: (string | null)[]; enemy: string[]; mySeat: number | null }) {
  const { name } = useApp();
  const { data, error, keys, mine } = useLoadout(map, mode, ally, enemy, mySeat);
  const [sel, setSel] = useState<string | null>(null);
  useEffect(() => setSel(null), [mine]);
  if (!keys.length) return null;
  const key = sel && keys.includes(sel) ? sel : (mine ?? keys[0]);
  const d = data.find((x) => x.brawler === key);
  const rest = d ? [...d.sp.slice(1), ...d.gadget.slice(1), ...d.gears.slice(2)] : [];
  return (
    <section className="kit">
      <Art key={key} k={key} />
      <h2>{name(key)} 세팅</h2>
      <div className="kit-who">
        {keys.map((k) => (
          <button key={k} className={k === key ? 'on' : ''} onClick={() => setSel(k)} aria-label={`${name(k)}${k === mine ? ', 내 브롤러' : ''}`}>
            <Avatar k={k} size={46} />
          </button>
        ))}
      </div>
      {error && <p className="error small">{error}</p>}
      {d && (
        <>
          <div className="kit-grid">
            <Item title="스타파워" o={d.sp[0]} />
            <Item title="가젯" o={d.gadget[0]} />
            <Item title="기어" o={d.gears[0]} gear />
            <Item title="기어" o={d.gears[1]} gear />
          </div>
          <div className="kit-more">
            {d.notes.map((n) => (
              <p key={n}>{n}</p>
            ))}
            {d.ready && d.ready.missing.length > 0 && (
              <p>
                내 {name(key)}: {d.ready.missing.join(', ')}
              </p>
            )}
            {rest.length > 0 && <p>다른 선택: {rest.map((o) => (d.gears.includes(o) ? `${o.label} 기어` : o.name) + (o.owned === false ? ' (미보유)' : '')).join(', ')}</p>}
            <p>
              {d.bush && `부시 ${d.bush.percent}%인 맵. `}
              {d.sp[0] && `스타파워·가젯은 ${mix(d.sp[0])}, 기어는 ${d.gears[0] ? mix(d.gears[0]) : '자료 없음'}. `}
              {d.source && (
                <a href={`https://www.youtube.com/watch?v=${d.source.videoId}`} target="_blank" rel="noreferrer">
                  섬원 {d.source.about} ({d.source.date})
                </a>
              )}
            </p>
          </div>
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

function Item({ title, o, gear }: { title: string; o?: LoadoutOption; gear?: boolean }) {
  const none = !o || o.owned === false;
  return (
    <div className={`kit-item${none ? ' none' : ''}`}>
      <span>{gear || !o ? title : o.label}</span>
      <b>{none ? '없음' : gear ? o.label : o.name}</b>
      <span>{none ? (o ? `얻는다면 ${gear ? o.label : o.name}` : '') : o.why.slice(0, 2).join(', ')}</span>
    </div>
  );
}
