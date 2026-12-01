import { useEffect, useState } from 'react';
import type { BrawlerDetail, DataSummary, MatchupRow, TierRow } from '../../../shared/types.ts';
import { Avatar } from '../components/Avatar.tsx';
import { api } from '../lib/api.ts';
import { pct, ROLE_LABEL, useApp } from '../lib/store.tsx';

const TIERS: TierRow['tier'][] = ['S', 'A', 'B', 'C', 'D'];

export function MetaPage() {
  const { modes, maps, name, byKey } = useApp();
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

  const scope = map ?? (mode ? modes[mode]?.ko : '전체 모드');

  return (
    <div className="meta-page">
      <section className="panel context-bar">
        <div className="field">
          <span className="label">모드</span>
          <div className="chips">
            <button
              className={`chip${!mode ? ' active' : ''}`}
              onClick={() => {
                setMode(null);
                setMap(null);
              }}
            >
              전체
            </button>
            {Object.entries(modes).map(([id, m]) => (
              <button
                key={id}
                className={`chip${mode === id ? ' active' : ''}`}
                onClick={() => {
                  setMode(id);
                  setMap(null);
                }}
              >
                {m.ko}
              </button>
            ))}
          </div>
        </div>
        <div className="field">
          <span className="label">맵</span>
          <select value={map ?? ''} onChange={(e) => setMap(e.target.value || null)} disabled={!mode}>
            <option value="">{mode ? '모드 전체' : '모드를 먼저 선택'}</option>
            {maps
              .filter((m) => m.mode === mode)
              .map((m) => (
                <option key={m.name} value={m.name}>
                  {m.name}
                  {m.games ? ` (${m.games.toLocaleString()}판)` : ''}
                </option>
              ))}
          </select>
        </div>
        <div className="seg push">
          <button className={view === 'tier' ? 'on' : ''} onClick={() => setView('tier')}>
            티어표
          </button>
          <button className={view === 'table' ? 'on' : ''} onClick={() => setView('table')}>
            상세 표
          </button>
        </div>
      </section>

      {data && (
        <p className="muted small pad-x">
          {scope} · 최근 {data.windowDays}일 · {data.mapMatches.toLocaleString()}경기
          {data.confidence === 'heuristic' && ' — 실제 데이터가 부족해 역할 기반 추정치가 섞여 있습니다.'}
        </p>
      )}

      <div className="meta-main">
        <section className="panel">
          {data?.confidence === 'heuristic' && view === 'tier' ? (
            <div className="empty">
              <h3>아직 {scope}의 실제 경기 데이터가 없습니다</h3>
              <p className="muted">
                티어표는 실제 랭크 경기 결과로 만듭니다. <a href="#data">데이터·설정</a>에서 공식 API 수집기를 켜거나, 드래프트가 끝난 뒤
                승패를 기록하면 채워집니다. 그 전까지 드래프트 추천은 역할 기반 추정으로 동작합니다.
              </p>
              <button className="btn" onClick={() => setView('table')}>
                추정치 표로 보기
              </button>
            </div>
          ) : view === 'tier' ? (
            <div className="tiers">
              {TIERS.map((t) => (
                <div key={t} className="tier-row">
                  <span className={`tier-badge t${t}`}>{t}</span>
                  <div className="tier-items">
                    {rows
                      .filter((r) => r.tier === t)
                      .map((r) => (
                        <button
                          key={r.brawler}
                          className={`tier-item${focus === r.brawler ? ' on' : ''}`}
                          onClick={() => setFocus(r.brawler)}
                          title={`${name(r.brawler)} · 승률 ${pct(r.winRate)} · ${r.sample}판`}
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
                  <th>브롤러</th>
                  <th>역할</th>
                  <th>티어</th>
                  <th>승률</th>
                  <th>픽률</th>
                  <th>표본</th>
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
            <p className="muted pad">브롤러를 누르면 상성·시너지·강한 맵을 보여줍니다.</p>
          ) : (
            <>
              <header className="detail-head">
                <Avatar k={detail.brawler} size={64} />
                <div>
                  <h3>{name(detail.brawler)}</h3>
                  <div className="muted small">
                    {ROLE_LABEL[byKey.get(detail.brawler)?.role ?? 'unknown']} · {scope} 승률 {pct(detail.winRate)} ·{' '}
                    {detail.sample.toLocaleString()}판
                  </div>
                </div>
              </header>
              <MatchList title="상대하기 어려운 브롤러 (카운터)" rows={detail.counters} neg />
              <MatchList title="상대하기 좋은 브롤러" rows={detail.goodAgainst} />
              <MatchList title="같이 하면 좋은 브롤러" rows={detail.synergies} />
              {detail.bestMaps.length > 0 && (
                <div className="detail-sec">
                  <h4>강한 맵</h4>
                  <ul className="mini">
                    {detail.bestMaps.map((m) => (
                      <li key={m.map}>
                        <span>
                          {m.map} <span className="muted small">{modes[m.mode]?.ko}</span>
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
              <span className="muted small"> {r.sample > 0 ? `${r.sample}판` : '추정'}</span>
            </span>
          </li>
        ))}
      </ul>
    </div>
  );
}
