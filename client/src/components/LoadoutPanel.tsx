import { gameName, t } from '../../../shared/i18n.ts';
import { useEffect, useState } from 'react';
import type { Inventory } from '../../../shared/engine/inventory.ts';
import type { LoadoutAdvice, LoadoutOption } from '../../../shared/types.ts';
import { api } from '../lib/api.ts';
import { useApp } from '../lib/store.tsx';
import { sleep } from '../lib/ticker.ts';
import { Art } from './Art.tsx';
import { Avatar } from './Avatar.tsx';

/** The advice for the picked teammates; the player's own brawler only gets parts the player owns. */
export function useLoadout(map: string | null, mode: string | null, ally: (string | null)[], enemy: string[], mySeat: number | null, owned: Record<string, Inventory> = {}) {
  const { inventory } = useApp();
  const [data, setData] = useState<LoadoutAdvice[]>([]);
  const [error, setError] = useState('');
  const [retry, setRetry] = useState(0);
  const keys = ally.filter((k): k is string => !!k);
  const mine = mySeat !== null ? ally[mySeat] : null;
  const id = [map, mode, ...keys, '|', ...enemy, mine, '|', ...Object.entries(owned).map(([k, v]) => `${k}:${v.tag}:${v.t}`)].join();
  useEffect(() => {
    if (!keys.length) return setData([]);
    let live = true;
    api
      .loadout({ brawlers: keys, map, mode, ally: keys, enemy, mine, inventory, owned })
      .then((d) => {
        if (!live) return;
        setData(d);
        setError('');
      })
      .catch((e) => {
        if (!live) return;
        setError(t(`세팅을 다시 불러오는 중… (${(e as Error).message})`, `Loading the loadout again… (${(e as Error).message})`));
        void sleep(1500).then(() => live && setRetry((r) => r + 1));
      });
    return () => {
      live = false;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [id, retry, inventory]);
  return { data, error, keys, mine };
}

export function LoadoutPanel({
  map,
  mode,
  ally,
  enemy,
  mySeat,
  owned,
}: {
  map: string | null;
  mode: string | null;
  ally: (string | null)[];
  enemy: string[];
  mySeat: number | null;
  owned?: Record<string, Inventory>;
}) {
  const { name } = useApp();
  const { data, error, keys, mine } = useLoadout(map, mode, ally, enemy, mySeat, owned);
  const [sel, setSel] = useState<string | null>(null);
  useEffect(() => setSel(null), [mine]);
  if (!keys.length) return null;
  const key = sel && keys.includes(sel) ? sel : (mine ?? keys[0]);
  const d = data.find((x) => x.brawler === key);
  const rest = d ? [...d.sp.slice(1), ...d.gadget.slice(1), ...d.gears.slice(2)] : [];
  return (
    <section className="kit">
      <Art key={key} k={key} />
      <h2>{t(`${name(key)} 세팅`, `${name(key)} loadout`)}</h2>
      <div className="kit-who">
        {keys.map((k) => (
          <button key={k} className={k === key ? 'on' : ''} onClick={() => setSel(k)} aria-label={`${name(k)}${k === mine ? t(', 내 브롤러', ', my brawler') : ''}`}>
            <Avatar k={k} size={46} />
          </button>
        ))}
      </div>
      {error && <p className="error small">{error}</p>}
      {d && (
        <>
          <div className="kit-grid">
            <Item title={t('스타파워', 'Star power')} o={d.sp[0]} />
            <Item title={t('가젯', 'Gadget')} o={d.gadget[0]} />
            <Item title={t('기어', 'Gear')} o={d.gears[0]} gear />
            <Item title={t('기어', 'Gear')} o={d.gears[1]} gear />
          </div>
          <div className="kit-more">
            {d.notes.map((n) => (
              <p key={n}>{n}</p>
            ))}
            {d.ready && d.ready.missing.length > 0 && (
              <p>
                {key === mine || !owned?.[key] ? t(`내 ${name(key)}`, `My ${name(key)}`) : t(`${owned[key].name}님의 ${name(key)}`, `${owned[key].name}’s ${name(key)}`)}: {d.ready.missing.join(', ')}
              </p>
            )}
            {rest.length > 0 && (
              <p>
                {t('다른 선택', 'Other choices')}:{' '}
                {rest.map((o) => (d.gears.includes(o) ? t(`${o.label} 기어`, `${o.label} gear`) : gameName(o.name)) + (o.owned === false ? t(' (미보유)', ' (not owned)') : '')).join(', ')}
              </p>
            )}
            <p>
              {d.bush && t(`부시 ${d.bush.percent}%인 맵. `, `A map with ${d.bush.percent}% bushes. `)}
              {d.sp[0] && t(`스타파워·가젯은 ${mix(d.sp[0])}, 기어는 ${d.gears[0] ? mix(d.gears[0]) : '자료 없음'}. `, `Star power and gadget: ${mix(d.sp[0])}; gears: ${d.gears[0] ? mix(d.gears[0]) : 'no data'}. `)}
              {d.source && (
                <a href={`https://www.youtube.com/watch?v=${d.source.videoId}`} target="_blank" rel="noreferrer">
                  {t('섬원', 'SOMEONE')} {d.source.about} ({d.source.date})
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
    [t('섬원', 'SOMEONE'), o.share.someone],
    ['brawl-up', o.share.site],
    [t('맵·상대', 'map and enemies'), o.share.rule],
  ]
    .filter(([, v]) => v)
    .map(([k, v]) => `${k} ${v}%`)
    .join(' + ') || t('자료 없음', 'no data');

function Item({ title, o, gear }: { title: string; o?: LoadoutOption; gear?: boolean }) {
  const none = !o || o.owned === false;
  return (
    <div className={`kit-item${none ? ' none' : ''}`}>
      <span>{gear || !o ? title : o.label}</span>
      <b>{none ? t('없음', 'None') : gear ? o.label : gameName(o.name)}</b>
      <span>{none ? (o ? t(`얻는다면 ${gear ? o.label : gameName(o.name)}`, `Get ${gear ? o.label : gameName(o.name)} first`) : '') : o.why.slice(0, 2).join(', ')}</span>
    </div>
  );
}
