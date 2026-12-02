import { t } from '../../../shared/i18n.ts';
import { useEffect, useState } from 'react';
import type { BrawlerDetail, DataSummary, MatchupRow, TierRow } from '../../../shared/types.ts';
import { Avatar } from '../components/Avatar.tsx';
import { api } from '../lib/api.ts';
import { pct, ROLE_LABEL, useApp } from '../lib/store.tsx';

const TIERS: TierRow['tier'][] = ['S', 'A', 'B', 'C', 'D'];

export function MetaPage() {
  const { modes, maps, name, byKey, modeName, mapName } = useApp();
  const [mode, setMode] = useState<string | null>(null);
  const [map, setMap] = useState<string | null>(null);
  const [rows, setRows] = useState<TierRow[]>([]);
  const [data, setData] = useState<DataSummary | null>(null);
  const [focus, setFocus] = useState<string | null>(null);
  const [detail, setDetail] = useState<BrawlerDetail | null>(null);
  const [view, setView] = useState<'tier' | 'table'>('tier');

  useEffect(() => {
    api.tier(mode, map).then((r) => {
      setRows(r.rows);
      setData(r.data);
    });
  }, [mode, map]);

  useEffect(() => {
    if (!focus) return setDetail(null);
    api.brawler(focus, mode, map).then(setDetail);
  }, [focus, mode, map]);

  const scope = map ? mapName(map) : mode ? modeName(mode) : t('전체 모드', 'All modes');

  return (
    <div className="page meta-page">
      <section className="meta-bar">
        <h1 className="map-title">{t('메타', 'Meta')}</h1>
        <div>
          <div className="chips">
            <button
              className={`chip${!mode ? ' active' : ''}`}
              onClick={() => {
                setMode(null);
                setMap(null);
              }}
            >
              {t('전체', 'All')}
            </button>
            {Object.keys(modes).map((id) => (
              <button
                key={id}
                className={`chip${mode === id ? ' active' : ''}`}
                onClick={() => {
                  setMode(id);
                  setMap(null);
                }}
              >
                {modeName(id)}
              </button>
            ))}
          </div>
        </div>
        <div className="row">
          <select value={map ?? ''} onChange={(e) => setMap(e.target.value || null)} disabled={!mode}>
            <option value="">{mode ? t('모드 전체', 'Whole mode') : t('모드를 먼저 선택', 'Choose a mode first')}</option>
            {maps
              .filter((m) => m.mode === mode)
              .map((m) => (
                <option key={m.name} value={m.name}>
                  {mapName(m.name)}
                  {m.games ? t(` (${m.games.toLocaleString()}판)`, ` (${m.games.toLocaleString()} games)`) : ''}
                </option>
              ))}
          </select>
        <div className="seg">
          <button className={view === 'tier' ? 'on' : ''} onClick={() => setView('tier')}>
            {t('티어표', 'Tiers')}
          </button>
          <button className={view === 'table' ? 'on' : ''} onClick={() => setView('table')}>
            {t('상세 표', 'Table')}
          </button>
        </div>
        </div>
      </section>

      {data && (
        <p className="muted small">
          {t(`${scope}, 최근 ${data.windowDays}일 ${data.mapMatches.toLocaleString()}경기`, `${scope}, last ${data.windowDays} days, ${data.mapMatches.toLocaleString()} matches`)}
          {data.confidence === 'heuristic' && t(' — 실제 데이터가 부족해 역할 기반 추정치가 섞여 있습니다.', ': too few real matches, so estimates from roles are mixed in.')}
        </p>
      )}

      <div className="meta-main">
        <section>
          {data?.confidence === 'heuristic' && view === 'tier' ? (
            <div className="empty">
              <h3>{t(`아직 ${scope}의 실제 경기 데이터가 없습니다`, `No real matches for ${scope} yet`)}</h3>
              <p className="muted">
                {t('티어표는 실제 랭크 경기 결과로 만듭니다.', 'Tiers come from real ranked results.')} <a href="#data">{t('데이터·설정', 'Settings')}</a>
                {t(
                  '에서 공식 API 수집기를 켜거나, 드래프트가 끝난 뒤 승패를 기록하면 채워집니다. 그 전까지 드래프트 추천은 역할 기반 추정으로 동작합니다.',
                  ': turn on the official API collector there, or record wins and losses after drafts. Until then the draft advice estimates from roles.',
                )}
              </p>
              <button className="btn" onClick={() => setView('table')}>
                {t('추정치 표로 보기', 'See the estimates as a table')}
              </button>
            </div>
          ) : view === 'tier' ? (
            <div className="tiers">
              {TIERS.map((tier) => (
                <div key={tier} className="tier-row">
                  <span className={`tier-badge t${tier}`}>{tier}</span>
                  <div className="tier-items">
                    {rows
                      .filter((r) => r.tier === tier)
                      .map((r) => (
                        <button
                          key={r.brawler}
                          className={`tier-item${focus === r.brawler ? ' on' : ''}`}
                          onClick={() => setFocus(r.brawler)}
                          title={t(`${name(r.brawler)} · 승률 ${pct(r.winRate)} · ${r.sample}판`, `${name(r.brawler)} · win rate ${pct(r.winRate)} · ${r.sample} games`)}
                        >
                          <Avatar k={r.brawler} size={50} />
                          <span>{pct(r.winRate)}</span>
                        </button>
                      ))}
                  </div>
                </div>
              ))}
            </div>
          ) : (
            <table className="table">
              <thead>
                <tr>
                  <th>#</th>
                  <th>{t('브롤러', 'Brawler')}</th>
                  <th>{t('역할', 'Role')}</th>
                  <th>{t('티어', 'Tier')}</th>
                  <th>{t('승률', 'Win rate')}</th>
                  <th>{t('픽률', 'Pick rate')}</th>
                  <th>{t('표본', 'Games')}</th>
                </tr>
              </thead>
              <tbody>
                {rows.map((r, i) => (
                  <tr key={r.brawler} onClick={() => setFocus(r.brawler)} className={focus === r.brawler ? 'on' : ''}>
                    <td className="muted">{i + 1}</td>
                    <td className="name-cell">
                      <Avatar k={r.brawler} size={28} /> {name(r.brawler)}
                    </td>
                    <td className="muted">{ROLE_LABEL[byKey.get(r.brawler)?.role ?? 'unknown']}</td>
                    <td>
                      <span className={`tier-badge small t${r.tier}`}>{r.tier}</span>
                    </td>
                    <td>{pct(r.winRate)}</td>
                    <td>{pct(r.pickRate)}</td>
                    <td className="muted">{r.sample.toLocaleString()}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          )}
        </section>

        <aside className="panel detail">
          {!detail ? (
            <p className="muted pad">{t('브롤러를 누르면 상성·시너지·강한 맵을 보여줍니다.', 'Tap a brawler to see matchups, synergies and its best maps.')}</p>
          ) : (
            <>
              <header className="detail-head">
                <Avatar k={detail.brawler} size={64} />
                <div>
                  <h3>{name(detail.brawler)}</h3>
                  <div className="muted small">
                    {ROLE_LABEL[byKey.get(detail.brawler)?.role ?? 'unknown']} ·{' '}
                    {t(`${scope} 승률 ${pct(detail.winRate)} · ${detail.sample.toLocaleString()}판`, `${scope} win rate ${pct(detail.winRate)} · ${detail.sample.toLocaleString()} games`)}
                  </div>
                </div>
              </header>
              <MatchList title={t('상대하기 어려운 브롤러 (카운터)', 'Hard to face (counters)')} rows={detail.counters} neg />
              <MatchList title={t('상대하기 좋은 브롤러', 'Good to face')} rows={detail.goodAgainst} />
              <MatchList title={t('같이 하면 좋은 브롤러', 'Good together')} rows={detail.synergies} />
              {detail.bestMaps.length > 0 && (
                <div className="detail-sec">
                  <h4>{t('강한 맵', 'Best maps')}</h4>
                  <ul className="mini">
                    {detail.bestMaps.map((m) => (
                      <li key={m.map}>
                        <span>
                          {mapName(m.map)} <span className="muted small">{modeName(m.mode)}</span>
                        </span>
                        <b>{pct(m.winRate)}</b>
                      </li>
                    ))}
                  </ul>
                </div>
              )}
            </>
          )}
        </aside>
      </div>
    </div>
  );
}

function MatchList({ title, rows, neg }: { title: string; rows: MatchupRow[]; neg?: boolean }) {
  const { name } = useApp();
  return (
    <div className="detail-sec">
      <h4>{title}</h4>
      <ul className="mini">
        {rows.map((r) => (
          <li key={r.brawler}>
            <span className="name-cell">
              <Avatar k={r.brawler} size={26} /> {name(r.brawler)}
            </span>
            <span>
              <b className={neg ? 'neg' : 'pos'}>
                {r.delta >= 0 ? '+' : ''}
                {(r.delta * 25).toFixed(1)}%p
              </b>
              <span className="muted small"> {r.sample > 0 ? t(`${r.sample}판`, `${r.sample} games`) : t('추정', 'estimate')}</span>
            </span>
          </li>
        ))}
      </ul>
    </div>
  );
}
