import { t } from '../../../shared/i18n.ts';
import { useEffect, useState } from 'react';
import type { BrawlerDetail, DataSummary, MatchupRow, TierRow } from '../../../shared/types.ts';
import { Avatar } from '../components/Avatar.tsx';
import { Diverge, Meter, Scatter, Stat } from '../components/Charts.tsx';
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
  const [view, setView] = useState<'tier' | 'map' | 'table'>('tier');
  /** Masters-and-up ranked games only; `topShown` says whether the data had them. */
  const [top, setTop] = useState(false);
  const [topShown, setTopShown] = useState(false);

  useEffect(() => {
    api.tier(mode, map, top).then((r) => {
      setRows(r.rows);
      setData(r.data);
      setTopShown(!!r.top);
    });
  }, [mode, map, top]);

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
        <div className="seg" role="group" aria-label={t('랭크', 'Rank')}>
          <button className={!top ? 'on' : ''} onClick={() => setTop(false)}>
            {t('전체 랭크', 'All ranks')}
          </button>
          <button className={top ? 'on' : ''} onClick={() => setTop(true)}>
            {t('마스터 이상', 'Masters+')}
          </button>
        </div>
        <div className="seg">
          <button className={view === 'tier' ? 'on' : ''} onClick={() => setView('tier')}>
            {t('티어표', 'Tiers')}
          </button>
          <button className={view === 'map' ? 'on' : ''} onClick={() => setView('map')}>
            {t('분포도', 'Chart')}
          </button>
          <button className={view === 'table' ? 'on' : ''} onClick={() => setView('table')}>
            {t('상세 표', 'Table')}
          </button>
        </div>
        </div>
      </section>

      {data && (
        <>
          <div className="stats">
            <Stat
              label={topShown ? t('마스터 이상 경기', 'Masters+ matches') : t('분석한 경기', 'Matches analysed')}
              value={data.mapMatches.toLocaleString()}
              note={t(`${scope} · 최근 ${data.windowDays}일`, `${scope} · last ${data.windowDays} days`)}
              focus={topShown}
            />
            <Stat label={t('브롤러', 'Brawlers')} value={String(rows.length)} note={t(`S티어 ${rows.filter((r) => r.tier === 'S').length}명`, `${rows.filter((r) => r.tier === 'S').length} in tier S`)} />
            <Stat
              label={t('자료 신뢰도', 'Confidence')}
              value={{ high: t('높음', 'High'), medium: t('보통', 'Medium'), low: t('낮음', 'Low'), heuristic: t('추정', 'Estimate') }[data.confidence]}
              note={data.calibrated ? t('최신 경기로 검증한 모델', 'Model tested on the newest games') : t('검증 전', 'Not tested yet')}
              focus={data.confidence === 'high'}
            />
          </div>
          {top && !topShown && (
            <p className="muted small">{t('마스터 이상 자료는 다음 자료 갱신 때부터 보여요. 지금은 전체 랭크예요.', 'Masters+ figures come with the next data update; these are all ranks.')}</p>
          )}
          {data.confidence === 'heuristic' && (
            <p className="muted small">{t('실제 데이터가 부족해 역할 기반 추정치가 섞여 있습니다.', 'Too few real matches, so estimates from roles are mixed in.')}</p>
          )}
        </>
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
          ) : view === 'map' ? (
            <section className="panel chart-panel">
              <header className="panel-head">
                <h3>{t('승률과 픽률', 'Win rate and pick rate')}</h3>
                <span className="muted small">
                  {t('점 하나가 브롤러 하나예요. 가로선 위는 지는 것보다 이기는 쪽, 오른쪽일수록 많이 뽑혀요. 누르면 자세히 봐요.', 'Each dot is a brawler. Above the line it wins more than it loses; further right it is picked more. Tap one for details.')}
                </span>
              </header>
              <Scatter
                dots={rows
                  .filter((r) => r.sample > 0)
                  .map((r, i) => ({ key: r.brawler, name: name(r.brawler), x: r.pickRate, y: r.winRate, labelled: i < 5 }))}
                focus={focus}
                onPick={setFocus}
                xLabel={t('픽률', 'Pick rate')}
                yLabel={t('승률', 'Win rate')}
                fmtX={(v) => pct(v, 0)}
                fmtY={(v) => pct(v, 0)}
                corners={[t('숨은 강자', 'Hidden gems'), t('메타 핵심', 'Meta core'), t('비주류', 'Rarely seen'), t('인기만 높음', 'Popular, losing')]}
              />
            </section>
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
                  <th className="opt">#</th>
                  <th>{t('브롤러', 'Brawler')}</th>
                  <th className="opt">{t('역할', 'Role')}</th>
                  <th>{t('티어', 'Tier')}</th>
                  <th className="col-bar">
                    {t('승률', 'Win rate')} <span className="opt-note">{t('(가운데 50%)', '(middle 50%)')}</span>
                  </th>
                  <th className="col-bar col-pick">{t('픽률', 'Pick rate')}</th>
                  <th className="opt">{t('표본', 'Games')}</th>
                </tr>
              </thead>
              <tbody>
                {rows.map((r, i) => (
                  <tr key={r.brawler} onClick={() => setFocus(r.brawler)} className={focus === r.brawler ? 'on' : ''}>
                    <td className="muted opt">{i + 1}</td>
                    <td className="name-cell">
                      <Avatar k={r.brawler} size={28} /> {name(r.brawler)}
                    </td>
                    <td className="muted opt">{ROLE_LABEL[byKey.get(r.brawler)?.role ?? 'unknown']}</td>
                    <td>
                      <span className={`tier-badge small t${r.tier}`}>{r.tier}</span>
                    </td>
                    <td className="col-bar">
                      <Diverge value={r.winRate - 0.5} max={0.1} label={pct(r.winRate)} name={t('승률', 'Win rate')} />
                    </td>
                    <td className="col-bar col-pick">
                      <span className="meter-cell">
                        <Meter value={r.pickRate / Math.max(0.0001, ...rows.map((x) => x.pickRate))} name={`${t('픽률', 'Pick rate')} ${pct(r.pickRate)}`} />
                        <span className="num">{pct(r.pickRate)}</span>
                      </span>
                    </td>
                    <td className="muted opt">{r.sample.toLocaleString()}</td>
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
      <ul className="mini bars">
        {rows.map((r) => (
          <li key={r.brawler}>
            <span className="name-cell">
              <Avatar k={r.brawler} size={26} /> {name(r.brawler)}
              <span className="muted small num">{r.sample > 0 ? t(`${r.sample}판`, `${r.sample} g`) : t('추정', 'est.')}</span>
            </span>
            <Diverge value={neg ? -Math.abs(r.delta) : r.delta} max={0.6} label={`${r.delta >= 0 ? '+' : ''}${(r.delta * 25).toFixed(1)}%p`} name={name(r.brawler)} />
          </li>
        ))}
      </ul>
    </div>
  );
}
