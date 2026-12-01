import { useEffect, useState } from 'react';
import type { MetaSources, Role, Settings, Status } from '../../../shared/types.ts';
import { Avatar } from '../components/Avatar.tsx';
import { ago } from '../App.tsx';
import { api, type UserMatch } from '../lib/api.ts';
import { STANDALONE } from '../lib/mode.ts';
import { matchesQuery, ROLE_LABEL, useApp } from '../lib/store.tsx';

export function DataPage({ status, refresh }: { status: Status | null; refresh: () => void }) {
  const { roster, mains, setMains, name, reload, modeName } = useApp();
  const [settings, setSettings] = useState<Settings | null>(null);
  const [busy, setBusy] = useState('');
  const [msg, setMsg] = useState('');
  const [q, setQ] = useState('');
  const [history, setHistory] = useState<UserMatch[]>([]);
  const [editRoster, setEditRoster] = useState(false);

  const [taught, setTaught] = useState<{ id: number; brawler: string; image: string; note: string; kind: string }[]>([]);

  const [meta, setMeta] = useState<MetaSources | null>(null);
  useEffect(() => {
    const load = () => api.metaSources().then(setMeta).catch(() => {});
    void load();
    const id = setInterval(load, 5000);
    return () => clearInterval(id);
  }, []);

  useEffect(() => {
    api.settings().then(setSettings);
    api.userMatches().then(setHistory);
    api.templates().then(setTaught);
  }, []);

  const run = async (label: string, f: () => Promise<unknown>) => {
    setBusy(label);
    setMsg('');
    try {
      const r = await f();
      if (r && typeof r === 'object' && 'message' in r) setMsg(String((r as { message: string }).message));
    } catch (e) {
      setMsg((e as Error).message);
    } finally {
      setBusy('');
      refresh();
    }
  };

  const save = (patch: Partial<Settings>) =>
    run('settings', async () => {
      setSettings(await api.saveSettings(patch));
      await reload();
    });

  const importFile = async (f: File | undefined) => {
    if (!f) return;
    await run('import', async () => {
      const r = await api.importData(JSON.parse(await f.text()));
      await reload();
      return { message: `${r.added.toLocaleString()}경기를 가져왔습니다.` };
    });
  };

  const c = status?.collector;
  const d = status?.data;
  const m = status?.model;
  const wins = history.filter((h) => h.winner === 0).length;

  return (
    <div className="page data-page">
      <h1 className="map-title">설정</h1>
      <div className="cards">
        {!STANDALONE && (
        <section className="panel card">
          <h3>
            메타 수집기 <span className={`dot ${c?.running ? 'busy' : c?.enabled ? 'on' : 'off'}`} />
          </h3>
          {c?.enabled ? (
            <>
              <dl>
                <dt>상태</dt>
                <dd>{c.running ? '수집 중…' : `대기 · ${c.intervalMin}분마다`}</dd>
                <dt>마지막 수집</dt>
                <dd>
                  {ago(c.lastRun?.finished ?? c.lastRun?.started)} {c.lastRun?.message && <span className="muted">· {c.lastRun.message}</span>}
                </dd>
                <dt>다음 수집</dt>
                <dd>{ago(c.nextRunAt)}</dd>
                <dt>추적 중인 플레이어</dt>
                <dd>{c.playersKnown.toLocaleString()}명</dd>
              </dl>
              <button className="btn primary" disabled={!!busy || c.running} onClick={() => run('crawl', api.runCollector)}>
                {busy === 'crawl' ? '수집 중…' : '지금 수집'}
              </button>
            </>
          ) : (
            <div className="muted small">
              <p>
                공식 Brawl Stars API 키가 없어 자동 수집이 꺼져 있습니다. 지금은 역할 기반 추정과 직접 기록한 경기만 사용합니다.
              </p>
              <ol>
                <li>developer.brawlstars.com 에서 키 생성 (허용 IP에 이 PC의 공인 IP 입력)</li>
                <li>
                  프로젝트 폴더의 <code>.env</code>에 <code>BRAWLSTARS_API_TOKEN=...</code> 입력
                </li>
                <li>서버 재시작 → 15분마다 상위 랭커들의 랭크 경기를 모읍니다</li>
              </ol>
            </div>
          )}
        </section>
        )}

        <section className="panel card">
          <h3>데이터</h3>
          <dl>
            <dt>저장된 경기</dt>
            <dd>{d?.totalMatches.toLocaleString() ?? '-'}</dd>
            <dt>분석 구간</dt>
            <dd>
              최근 {d?.windowDays}일 · {d?.windowMatches.toLocaleString()}경기
            </dd>
            <dt>출처</dt>
            <dd>
              {d && Object.keys(d.bySource).length
                ? Object.entries(d.bySource)
                    .map(([k, v]) => `${{ ranked: '랭크', trophy: '트로피', user: '내 기록' }[k] ?? k} ${v.toLocaleString()}`)
                    .join(' · ')
                : '없음'}
            </dd>
            <dt>최신 경기</dt>
            <dd>{ago(d?.newestMatch)}</dd>
            <dt>브롤러 목록</dt>
            <dd>
              {d?.roster}명 {d?.rosterSynced ? '(공식 API 동기화됨)' : '(기본 목록)'}
            </dd>
          </dl>
          {!STANDALONE && (
          <div className="row">
            <a className="btn" href="/api/export">
              내보내기
            </a>
            <label className="btn ghost file">
              가져오기
              <input type="file" accept="application/json" hidden onChange={(e) => importFile(e.target.files?.[0])} />
            </label>
          </div>
          )}
        </section>

        <section className="panel card">
          <h3>승률 모델</h3>
          {m?.calibrated ? (
            <dl>
              <dt>검증 경기 (최신 20%)</dt>
              <dd>{m.holdout.toLocaleString()}</dd>
              <dt>승패 적중률</dt>
              <dd>{((m.accuracy ?? 0) * 100).toFixed(1)}%</dd>
              <dt>로그 손실</dt>
              <dd>
                {m.logLoss?.toFixed(4)} <span className="muted small">(동전 던지기 0.6931)</span>
              </dd>
              <dt>보정 계수 α</dt>
              <dd>{m.alpha.toFixed(2)}</dd>
            </dl>
          ) : (
            <p className="muted small">경기가 400개 이상 모이면 최신 경기로 모델을 검증하고 승률을 자동 보정합니다.</p>
          )}
          {!STANDALONE && (
            <>
          <h3 className="mt">Claude 화면 인식 (선택 · 유료)</h3>
          <p className="small">
            {status?.vision.enabled ? (
              <>
                켜짐 · <code>{status.vision.model}</code>
              </>
            ) : (
              <span className="muted">
                꺼짐 — 무료 로컬 인식만으로 충분해요. 쓰려면 <code>.env</code>에 <code>ANTHROPIC_API_KEY</code>를 넣으세요.
              </span>
            )}
          </p>
            </>
          )}
        </section>

        {!STANDALONE && (
        <section className="panel card">
          <h3>분석 설정</h3>
          {settings && (
            <div className="form">
              <label>
                최근 며칠 경기로 메타 계산
                <select value={settings.windowDays} onChange={(e) => save({ windowDays: Number(e.target.value) })}>
                  {[3, 7, 14, 21, 30, 60, 90].map((n) => (
                    <option key={n} value={n}>
                      {n}일
                    </option>
                  ))}
                </select>
              </label>
              <label>
                최소 평균 랭크 레벨 (랭크 경기)
                <input
                  type="number"
                  min={0}
                  max={100}
                  value={settings.minLevel}
                  onChange={(e) => setSettings({ ...settings, minLevel: Number(e.target.value) })}
                  onBlur={() => save({ minLevel: settings.minLevel })}
                />
              </label>
              <label className="check">
                <input type="checkbox" checked={settings.includeTrophy} onChange={(e) => save({ includeTrophy: e.target.checked })} />
                트로피전 경기도 수집·사용 (표본 ↑, 정확도 ↓)
              </label>
            </div>
          )}
        </section>
        )}
      </div>

      {msg && <p className="ok-note small">{msg}</p>}

      {meta && (
        <section className="panel">
          <header className="panel-head">
            <h3>추천에 쓰는 자료</h3>
            <span className="muted small">
              픽 점수 = 상대 픽 {meta.weights.enemy * 100}% · 맵 {meta.weights.map * 100}% · 요즘 메타 {meta.weights.meta * 100}% · 우리 팀 시너지{' '}
              {meta.weights.synergy * 100}%
            </span>
            <button className="btn push" disabled={!!busy || meta.sites.running} onClick={() => run('meta', api.refreshMeta)}>
              {meta.sites.running ? '가져오는 중…' : '사이트 자료 새로 받기'}
            </button>
          </header>
          <div className="sources small">
            <div>
              <b>요즘 메타 = 섬원 {meta.mix.someone * 100}% + 메타 사이트 {meta.mix.sites * 100}% + 직접 모은 경쟁전 기록 {meta.mix.own * 100}%</b>
              <ul>
                {meta.sites.sources.map((s) => (
                  <li key={s.source}>
                    <a href={s.url} target="_blank" rel="noreferrer">
                      {s.label}
                    </a>{' '}
                    <span className="muted">
                      브롤러 {s.n}명 · {ago(s.t)}
                    </span>
                  </li>
                ))}
              </ul>
              {meta.sites.message && <p className="muted">{meta.sites.message}</p>}
              {meta.sites.errors.map((e) => (
                <p key={e} className="error">
                  {e}
                </p>
              ))}
            </div>
            <div>
              <b>
                <a href={meta.someone.channel} target="_blank" rel="noreferrer">
                  유튜브 섬원
                </a>{' '}
                · {meta.someone.checked}에 확인 · 티어 {meta.someone.tiers}명 · 세팅 {meta.someone.loadouts}명
              </b>
              <ul>
                {meta.someone.videos.map((v) => (
                  <li key={v.id}>
                    <span className="muted">{v.date}</span>{' '}
                    <a href={`https://www.youtube.com/watch?v=${v.id}`} target="_blank" rel="noreferrer">
                      {v.about}
                    </a>
                  </li>
                ))}
              </ul>
              <p className="muted">유튜브가 자동 수집을 막고 있어 영상은 사람이 보고 옮긴 내용이에요. 새 영상은 다시 옮겨야 반영돼요.</p>
            </div>
          </div>
        </section>
      )}

      <section className="panel">
        <header className="panel-head">
          <h3>내 선호 브롤러</h3>
          <span className="muted small">픽 추천에 숙련도 보정, 밴 추천에 “내 브롤러 카운터”가 반영됩니다.</span>
          <input className="search push" placeholder="검색" value={q} onChange={(e) => setQ(e.target.value)} />
        </header>
        <div className="grid">
          {roster
            .filter((b) => matchesQuery(b, q))
            .map((b) => {
              const on = mains.includes(b.key);
              return (
                <button
                  key={b.key}
                  className={`cell${on ? ' main' : ''}`}
                  onClick={() => setMains(on ? mains.filter((x) => x !== b.key) : [...mains, b.key])}
                >
                  <Avatar k={b.key} size={46} dim={!on && mains.length > 0} />
                  <span className="cell-name">{b.ko}</span>
                  {on && <span className="star">★</span>}
                </button>
              );
            })}
        </div>
      </section>

      <section className="panel">
        <header className="panel-head">
          <h3>학습된 인식 이미지</h3>
          <span className="muted small">
            드래프트 화면에서 알려준 그림들입니다 — 스킨(프로패스 등)과 밴 아이콘. 잘못 가르친 건 지우세요.
          </span>
        </header>
        {taught.length === 0 ? (
          <p className="muted small pad">아직 없습니다. 무료 로컬 인식에서 틀린 칸을 누르면 여기에 쌓입니다.</p>
        ) : (
          <div className="taught">
            {taught.map((t) => (
              <div key={t.id} className="taught-item">
                <img src={t.image} alt="" />
                <span>
                  {t.kind === 'map' ? t.brawler : t.brawler === '__EMPTY__' ? '빈 칸' : name(t.brawler)}
                  <span className="muted"> · {{ pick: '픽', ban: '밴', map: '맵' }[t.kind] ?? t.kind} · {t.note}</span>
                </span>
                <button
                  className="x"
                  title="지우기"
                  onClick={() => api.deleteTemplate(t.id).then(() => setTaught(taught.filter((x) => x.id !== t.id)))}
                >
                  ×
                </button>
              </div>
            ))}
          </div>
        )}
      </section>

      <section className="panel">
        <header className="panel-head">
          <h3>내 기록</h3>
          {history.length > 0 && (
            <span className="muted small">
              {history.length}판 · {wins}승 {history.length - wins}패 ({((wins / history.length) * 100).toFixed(0)}%)
            </span>
          )}
        </header>
        {history.length === 0 ? (
          <p className="muted small pad">드래프트가 끝난 뒤 승리/패배를 기록하면 여기에 쌓입니다.</p>
        ) : (
          <table className="table">
            <tbody>
              {history.slice(0, 30).map((h) => (
                <tr key={h.ts}>
                  <td className={h.winner === 0 ? 'pos' : 'neg'}>{h.winner === 0 ? '승' : '패'}</td>
                  <td className="muted small">{new Date(h.ts).toLocaleString('ko-KR')}</td>
                  <td>
                    {h.map} <span className="muted small">{modeName(h.mode)}</span>
                  </td>
                  <td>{[h.a1, h.a2, h.a3].map(name).join(', ')}</td>
                  <td className="muted">vs {[h.b1, h.b2, h.b3].map(name).join(', ')}</td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
      </section>

      <section className="panel">
        <header className="panel-head">
          <h3>브롤러 목록 편집</h3>
          <span className="muted small">한글 이름이나 역할이 틀렸으면 고치세요. 새 브롤러는 ‘미분류’로 들어옵니다.</span>
          <button className="btn push" onClick={() => setEditRoster(!editRoster)}>
            {editRoster ? '닫기' : '열기'}
          </button>
        </header>
        {editRoster && (
          <table className="table">
            <tbody>
              {[...roster]
                .sort((a, b) => Number(b.role === 'unknown') - Number(a.role === 'unknown') || a.ko.localeCompare(b.ko, 'ko'))
                .map((b) => (
                  <tr key={b.key}>
                    <td className="name-cell">
                      <Avatar k={b.key} size={28} /> <span className="muted small">{b.name}</span>
                    </td>
                    <td>
                      <input
                        defaultValue={b.ko}
                        onBlur={(e) => e.target.value !== b.ko && api.patchBrawler(b.key, { ko: e.target.value }).then(reload)}
                      />
                    </td>
                    <td>
                      <select value={b.role} onChange={(e) => api.patchBrawler(b.key, { role: e.target.value as Role }).then(reload)}>
                        {Object.entries(ROLE_LABEL).map(([r, l]) => (
                          <option key={r} value={r}>
                            {l}
                          </option>
                        ))}
                      </select>
                    </td>
                  </tr>
                ))}
            </tbody>
          </table>
        )}
      </section>
    </div>
  );
}
