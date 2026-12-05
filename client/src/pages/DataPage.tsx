import { useEffect, useState } from 'react';
import { getLang, LANGS, t } from '../../../shared/i18n.ts';
import type { MetaSources, Role, Settings, Status } from '../../../shared/types.ts';
import { Avatar } from '../components/Avatar.tsx';
import { SplitBar } from '../components/Charts.tsx';
import { ago } from '../App.tsx';
import { api, type UserMatch } from '../lib/api.ts';
import { chooseLang } from '../lib/lang.ts';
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
      return { message: t(`${r.added.toLocaleString()}경기를 가져왔습니다.`, `Imported ${r.added.toLocaleString()} matches.`) };
    });
  };

  const c = status?.collector;
  const d = status?.data;
  const m = status?.model;
  const wins = history.filter((h) => h.winner === 0).length;
  const lang = getLang();

  return (
    <div className="page data-page">
      <h1 className="map-title">{t('설정', 'Settings')}</h1>

      <section className="panel lang-panel">
        <header className="panel-head">
          <h3>언어 · Language</h3>
          <span className="muted small">{t('앱과 게임 위 추천 창의 모든 글이 이 언어로 나와요.', 'Every text in the app and in the window over the game uses this language.')}</span>
        </header>
        <div className="seg" role="radiogroup" aria-label="언어 · Language">
          {LANGS.map((l) => (
            <button key={l.id} role="radio" aria-checked={lang === l.id} className={lang === l.id ? 'on' : ''} onClick={() => lang !== l.id && chooseLang(l.id)}>
              {l.label}
            </button>
          ))}
        </div>
      </section>

      <div className="cards">
        {!STANDALONE && (
          <section className="panel card">
            <h3>
              {t('메타 수집기', 'Match collector')} <span className={`dot ${c?.running ? 'busy' : c?.enabled ? 'on' : 'off'}`} />
            </h3>
            {c?.enabled ? (
              <>
                <dl>
                  <dt>{t('상태', 'State')}</dt>
                  <dd>{c.running ? t('수집 중…', 'Collecting…') : t(`대기 · ${c.intervalMin}분마다`, `Waiting · every ${c.intervalMin} min`)}</dd>
                  <dt>{t('마지막 수집', 'Last run')}</dt>
                  <dd>
                    {ago(c.lastRun?.finished ?? c.lastRun?.started)} {c.lastRun?.message && <span className="muted">· {c.lastRun.message}</span>}
                  </dd>
                  <dt>{t('다음 수집', 'Next run')}</dt>
                  <dd>{ago(c.nextRunAt)}</dd>
                  <dt>{t('추적 중인 플레이어', 'Players followed')}</dt>
                  <dd>{c.playersKnown.toLocaleString()}</dd>
                </dl>
                <button className="btn primary" disabled={!!busy || c.running} onClick={() => run('crawl', api.runCollector)}>
                  {busy === 'crawl' ? t('수집 중…', 'Collecting…') : t('지금 수집', 'Collect now')}
                </button>
              </>
            ) : (
              <div className="muted small">
                <p>
                  {t(
                    '공식 Brawl Stars API 키가 없어 자동 수집이 꺼져 있습니다. 지금은 역할 기반 추정과 직접 기록한 경기만 사용합니다.',
                    'Collecting is off because there is no official Brawl Stars API key. For now only estimates from roles and your own recorded matches are used.',
                  )}
                </p>
                <ol>
                  <li>{t('developer.brawlstars.com 에서 키 생성 (허용 IP에 이 PC의 공인 IP 입력)', 'Make a key at developer.brawlstars.com (allow this PC’s public IP)')}</li>
                  <li>
                    {t('프로젝트 폴더의', 'Put')} <code>BRAWLSTARS_API_TOKEN=...</code> {t('를', 'in')} <code>.env</code>
                    {t('에 입력', ' in the project folder')}
                  </li>
                  <li>{t('서버 재시작 → 15분마다 상위 랭커들의 랭크 경기를 모읍니다', 'Restart the server: ranked matches of top players are collected every 15 minutes')}</li>
                </ol>
              </div>
            )}
          </section>
        )}

        <section className="panel card">
          <h3>{t('데이터', 'Data')}</h3>
          <dl>
            <dt>{t('저장된 경기', 'Matches kept')}</dt>
            <dd>{d?.totalMatches.toLocaleString() ?? '-'}</dd>
            <dt>{t('분석 구간', 'Window')}</dt>
            <dd>{t(`최근 ${d?.windowDays}일 · ${d?.windowMatches.toLocaleString()}경기`, `Last ${d?.windowDays} days · ${d?.windowMatches.toLocaleString()} matches`)}</dd>
            <dt>{t('출처', 'Sources')}</dt>
            <dd>
              {d && Object.keys(d.bySource).length
                ? Object.entries(d.bySource)
                    .map(([k, v]) => `${{ ranked: t('랭크', 'Ranked'), trophy: t('트로피', 'Trophy'), user: t('내 기록', 'Mine') }[k] ?? k} ${v.toLocaleString()}`)
                    .join(' · ')
                : t('없음', 'None')}
            </dd>
            <dt>{t('최신 경기', 'Newest match')}</dt>
            <dd>{ago(d?.newestMatch)}</dd>
            <dt>{t('브롤러 목록', 'Brawlers')}</dt>
            <dd>
              {d?.roster} {d?.rosterSynced ? t('(공식 API 동기화됨)', '(synced with the official API)') : t('(기본 목록)', '(built-in list)')}
            </dd>
          </dl>
          {!STANDALONE && (
            <div className="row">
              <a className="btn" href="/api/export">
                {t('내보내기', 'Export')}
              </a>
              <label className="btn ghost file">
                {t('가져오기', 'Import')}
                <input type="file" accept="application/json" hidden onChange={(e) => importFile(e.target.files?.[0])} />
              </label>
            </div>
          )}
        </section>

        <section className="panel card">
          <h3>{t('승률 모델', 'Win model')}</h3>
          {m?.calibrated ? (
            <dl>
              <dt>{t('검증 경기 (최신 20%)', 'Test matches (newest 20%)')}</dt>
              <dd>{m.holdout.toLocaleString()}</dd>
              <dt>{t('승패 적중률', 'Winner guessed right')}</dt>
              <dd>{((m.accuracy ?? 0) * 100).toFixed(1)}%</dd>
              <dt>{t('로그 손실', 'Log loss')}</dt>
              <dd>
                {m.logLoss?.toFixed(4)} <span className="muted small">{t('(동전 던지기 0.6931)', '(coin toss 0.6931)')}</span>
              </dd>
              <dt>{t('보정 계수 α', 'Scale α')}</dt>
              <dd>{m.alpha.toFixed(2)}</dd>
            </dl>
          ) : (
            <p className="muted small">
              {t('경기가 400개 이상 모이면 최신 경기로 모델을 검증하고 승률을 자동 보정합니다.', 'Once 400 matches are in, the model is tested on the newest ones and the win chance is tuned to them.')}
            </p>
          )}
          {!STANDALONE && (
            <>
              <h3 className="mt">{t('Claude 화면 인식 (선택 · 유료)', 'Claude screen reading (optional, paid)')}</h3>
              <p className="small">
                {status?.vision.enabled ? (
                  <>
                    {t('켜짐', 'On')} · <code>{status.vision.model}</code>
                  </>
                ) : (
                  <span className="muted">
                    {t('꺼짐 — 무료 로컬 인식만으로 충분해요. 쓰려면', 'Off: the free reading on this PC is enough. To use it, put')} <code>ANTHROPIC_API_KEY</code>{' '}
                    {t('를', 'in')} <code>.env</code>
                    {t('에 넣으세요.', '.')}
                  </span>
                )}
              </p>
            </>
          )}
        </section>

        {!STANDALONE && (
          <section className="panel card">
            <h3>{t('분석 설정', 'Analysis')}</h3>
            {settings && (
              <div className="form">
                <label>
                  {t('최근 며칠 경기로 메타 계산', 'Days of matches the meta is worked out from')}
                  <select value={settings.windowDays} onChange={(e) => save({ windowDays: Number(e.target.value) })}>
                    {[3, 7, 14, 21, 30, 60, 90].map((n) => (
                      <option key={n} value={n}>
                        {t(`${n}일`, `${n} days`)}
                      </option>
                    ))}
                  </select>
                </label>
                <label>
                  {t('최소 평균 랭크 레벨 (랭크 경기)', 'Lowest average rank level (ranked matches)')}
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
                  {t('트로피전 경기도 수집·사용 (표본 ↑, 정확도 ↓)', 'Also collect and use trophy matches (more matches, less accurate)')}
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
            <h3>{t('추천에 쓰는 자료', 'What the advice is based on')}</h3>
            <span className="muted small">{t('픽 점수가 어디서 오는지, 그 안의 요즘 메타는 또 어디서 오는지 비율로 보여줘요.', 'Where the pick score comes from, and where its current meta part comes from in turn.')}</span>
            <button className="btn push" disabled={!!busy || meta.sites.running} onClick={() => run('meta', api.refreshMeta)}>
              {meta.sites.running ? t('가져오는 중…', 'Fetching…') : t('사이트 자료 새로 받기', 'Fetch site data again')}
            </button>
          </header>
          <div className="mix">
            <div>
              <h4>{t('픽 점수', 'Pick score')}</h4>
              <SplitBar
                name={t('픽 점수 비율', 'Pick score parts')}
                parts={[
                  { label: t('상대 픽', 'Enemy picks'), value: meta.weights.enemy },
                  { label: t('맵', 'Map'), value: meta.weights.map },
                  { label: t('요즘 메타', 'Current meta'), value: meta.weights.meta },
                  { label: t('우리 팀 시너지', 'Team synergy'), value: meta.weights.synergy },
                ]}
              />
            </div>
            <div>
              <h4>{t('그중 요즘 메타', 'Its current meta part')}</h4>
              <SplitBar
                name={t('요즘 메타 비율', 'Current meta parts')}
                parts={[
                  { label: t('섬원', 'SOMEONE'), value: meta.mix.someone },
                  { label: t('메타 사이트', 'Meta sites'), value: meta.mix.sites },
                  { label: t('직접 모은 경쟁전', 'Ranked matches we collected'), value: meta.mix.own },
                ]}
              />
            </div>
          </div>
          <div className="sources small">
            <div>
              <b>{t('메타 사이트', 'Meta sites')}</b>
              <ul>
                {meta.sites.sources.map((s) => (
                  <li key={s.source}>
                    <a href={s.url} target="_blank" rel="noreferrer">
                      {s.label}
                    </a>{' '}
                    <span className="muted">
                      {s.maps !== undefined
                        ? s.maps
                          ? t(`맵 ${s.maps}개 · ${ago(s.t)}`, `${s.maps} maps · ${ago(s.t)}`)
                          : t('아직 없음 (앱에서 맵을 고르면 받아요)', 'none yet (read in the app when a map is drafted on)')
                        : s.games !== undefined
                        ? s.games
                          ? t(`대회 ${s.games.toLocaleString()}경기 · ${ago(s.t)}`, `${s.games.toLocaleString()} tournament games · ${ago(s.t)}`)
                          : t('아직 없음 (Liquipedia API 키 필요)', 'none yet (needs a Liquipedia API key)')
                        : t(`브롤러 ${s.n}명 · ${ago(s.t)}`, `${s.n} brawlers · ${ago(s.t)}`)}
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
                  {t('유튜브 섬원', 'SOMEONE on YouTube')}
                </a>{' '}
                ·{' '}
                {t(
                  `${meta.someone.checked}에 확인 · 티어 ${meta.someone.tiers}명 · 세팅 ${meta.someone.loadouts}명`,
                  `checked ${meta.someone.checked} · tiers for ${meta.someone.tiers} · loadouts for ${meta.someone.loadouts}`,
                )}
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
              <p className="muted">
                {t(
                  '유튜브가 자동 수집을 막고 있어 영상은 사람이 보고 옮긴 내용이에요. 새 영상은 다시 옮겨야 반영돼요.',
                  'YouTube does not allow automatic reading, so the videos were watched and written down by hand. New videos count once they are written down too.',
                )}
              </p>
            </div>
          </div>
        </section>
      )}

      <section className="panel">
        <header className="panel-head">
          <h3>{t('내 선호 브롤러', 'Brawlers I like to play')}</h3>
          <span className="muted small">
            {t('픽 추천에 숙련도 보정, 밴 추천에 “내 브롤러 카운터”가 반영됩니다.', 'Picks get a small bonus for them, and bans look for counters to them.')}
          </span>
          <input className="search push" placeholder={t('검색', 'Search')} value={q} onChange={(e) => setQ(e.target.value)} />
        </header>
        <div className="grid">
          {roster
            .filter((b) => matchesQuery(b, q))
            .map((b) => {
              const on = mains.includes(b.key);
              return (
                <button key={b.key} className={`cell${on ? ' main' : ''}`} onClick={() => setMains(on ? mains.filter((x) => x !== b.key) : [...mains, b.key])}>
                  <Avatar k={b.key} size={46} dim={!on && mains.length > 0} />
                  <span className="cell-name">{name(b.key)}</span>
                  {on && <span className="star">★</span>}
                </button>
              );
            })}
        </div>
      </section>

      <section className="panel">
        <header className="panel-head">
          <h3>{t('학습된 인식 이미지', 'Pictures taught for reading')}</h3>
          <span className="muted small">
            {t(
              '드래프트 화면에서 알려준 그림들입니다 — 스킨(프로패스 등)과 밴 아이콘. 잘못 가르친 건 지우세요.',
              'Pictures you taught on the draft screen: skins (Pro Pass and others) and ban icons. Delete any that are wrong.',
            )}
          </span>
        </header>
        {taught.length === 0 ? (
          <p className="muted small pad">
            {t('아직 없습니다. 무료 로컬 인식에서 틀린 칸을 누르면 여기에 쌓입니다.', 'None yet. They appear here when you correct a slot the free reading got wrong.')}
          </p>
        ) : (
          <div className="taught">
            {taught.map((x) => (
              <div key={x.id} className="taught-item">
                <img src={x.image} alt="" />
                <span>
                  {x.kind === 'map' ? x.brawler : x.brawler === '__EMPTY__' ? t('빈 칸', 'Empty') : name(x.brawler)}
                  <span className="muted">
                    {' '}
                    · {{ pick: t('픽', 'Pick'), ban: t('밴', 'Ban'), map: t('맵', 'Map') }[x.kind] ?? x.kind} · {x.note}
                  </span>
                </span>
                <button className="x" title={t('지우기', 'Delete')} onClick={() => api.deleteTemplate(x.id).then(() => setTaught(taught.filter((y) => y.id !== x.id)))}>
                  ×
                </button>
              </div>
            ))}
          </div>
        )}
      </section>

      <section className="panel">
        <header className="panel-head">
          <h3>{t('내 기록', 'My matches')}</h3>
          {history.length > 0 && (
            <span className="muted small">
              {t(
                `${history.length}판 · ${wins}승 ${history.length - wins}패 (${((wins / history.length) * 100).toFixed(0)}%)`,
                `${history.length} games · ${wins} won ${history.length - wins} lost (${((wins / history.length) * 100).toFixed(0)}%)`,
              )}
            </span>
          )}
        </header>
        {history.length === 0 ? (
          <p className="muted small pad">{t('드래프트가 끝난 뒤 승리/패배를 기록하면 여기에 쌓입니다.', 'Record a win or a loss after a draft and it shows up here.')}</p>
        ) : (
          <table className="table">
            <tbody>
              {history.slice(0, 30).map((h) => (
                <tr key={h.ts}>
                  <td className={h.winner === 0 ? 'pos' : 'neg'}>{h.winner === 0 ? t('승', 'W') : t('패', 'L')}</td>
                  <td className="muted small">{new Date(h.ts).toLocaleString(lang === 'en' ? 'en-US' : 'ko-KR')}</td>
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
          <h3>{t('브롤러 목록 편집', 'Edit the brawler list')}</h3>
          <span className="muted small">
            {t('한글 이름이나 역할이 틀렸으면 고치세요. 새 브롤러는 ‘미분류’로 들어옵니다.', 'Fix a Korean name or a role if it is wrong. New brawlers come in as “unsorted”.')}
          </span>
          <button className="btn push" onClick={() => setEditRoster(!editRoster)}>
            {editRoster ? t('닫기', 'Close') : t('열기', 'Open')}
          </button>
        </header>
        {editRoster && (
          <table className="table">
            <tbody>
              {[...roster]
                .sort((a, b) => Number(b.role === 'unknown') - Number(a.role === 'unknown') || name(a.key).localeCompare(name(b.key), lang))
                .map((b) => (
                  <tr key={b.key}>
                    <td className="name-cell">
                      <Avatar k={b.key} size={28} /> <span className="muted small">{b.name}</span>
                    </td>
                    <td>
                      <input defaultValue={b.ko} onBlur={(e) => e.target.value !== b.ko && api.patchBrawler(b.key, { ko: e.target.value }).then(reload)} />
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

      {/* Supercell's Fan Content Policy asks every fan tool to carry this line; it lives here instead of under every screen. */}
      <p className="legal">
        This material is unofficial and is not endorsed by Supercell. For more information see Supercell’s Fan Content Policy:{' '}
        <a href="https://www.supercell.com/fan-content-policy" target="_blank" rel="noreferrer">
          www.supercell.com/fan-content-policy
        </a>
        . {t('브롤러 그림: Brawlify', 'Brawler pictures: Brawlify')}
      </p>
    </div>
  );
}
