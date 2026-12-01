import { useEffect, useMemo, useState } from 'react';
import { cleanTag, type Inventory, type OwnedBrawler, type Readiness, readiness } from '../../../shared/engine/inventory.ts';
import { Avatar } from '../components/Avatar.tsx';
import { useNative } from '../components/StartCard.tsx';
import { api } from '../lib/api.ts';
import { loadTag, saveTag } from '../lib/collection.ts';
import { STANDALONE } from '../lib/mode.ts';
import { native } from '../lib/native.ts';
import { matchesQuery, useApp } from '../lib/store.tsx';

type Parts = { sp: string[]; gadget: string[]; gear: string[]; hyper: string[]; buffies: boolean };
type Filter = 'all' | 'ready' | 'part' | 'none';
const FILTERS: [Filter, string][] = [
  ['all', '전체'],
  ['ready', '준비 완료'],
  ['part', '빠진 것 있음'],
  ['none', '미보유'],
];

/** The player's own collection: read from the game account, or marked by hand. */
export function MinePage() {
  const { roster, inventory, setInventory } = useApp();
  const [filter, setFilter] = useState<Filter>('all');
  const [q, setQ] = useState('');
  const [open, setOpen] = useState<string | null>(null);
  const [parts, setParts] = useState<Record<string, Parts>>({});
  useEffect(() => {
    api
      .parts()
      .then(setParts)
      .catch(() => {});
  }, []);

  const rows = useMemo(
    () =>
      roster
        .map((b) => ({ b, r: inventory && Object.keys(parts).length ? readiness(inventory, b.key) : null }))
        .sort((x, y) => (y.r?.percent ?? 0) - (x.r?.percent ?? 0) || x.b.ko.localeCompare(y.b.ko, 'ko')),
    [roster, inventory, parts],
  );
  const is = (r: Readiness | null): Filter => (!r?.owned ? 'none' : r.missing.length ? 'part' : 'ready');
  const count = (f: Filter) => rows.filter(({ r }) => is(r) === f).length;
  const shown = rows.filter(({ b, r }) => (filter === 'all' || is(r) === filter) && matchesQuery(b, q));

  const change = (key: string, f: (o: OwnedBrawler) => OwnedBrawler | null) => {
    const inv: Inventory = inventory ?? { tag: '', name: '', t: Date.now(), brawlers: {} };
    const p = parts[key];
    const blank: OwnedBrawler = { power: 11, sp: [], gadget: [], gear: [], hyper: false, buffies: { gadget: false, sp: false, hyper: false }, trophies: 0 };
    const next = f(inv.brawlers[key] ?? (p ? { ...blank, sp: [...p.sp], gadget: [...p.gadget], gear: [...p.gear], hyper: p.hyper.length > 0, buffies: { gadget: p.buffies, sp: p.buffies, hyper: p.buffies } } : blank));
    const brawlers = { ...inv.brawlers };
    if (next) brawlers[key] = next;
    else delete brawlers[key];
    setInventory({ ...inv, brawlers });
  };

  const sel = open ? roster.find((b) => b.key === open) : null;
  return (
    <div className="page">
      <Connect />
      {inventory && (
        <>
          <section className="page">
            <div className="mine-num">
              <b>{Object.keys(inventory.brawlers).length}</b>
              <span>
                / {roster.length}명 보유
                <br />
                <span className="muted small">
                  준비 완료 {count('ready')}명, 빠진 것 있음 {count('part')}명
                </span>
              </span>
            </div>
            <input className="search" placeholder="이름이나 초성으로 찾기" value={q} onChange={(e) => setQ(e.target.value)} />
            <div className="chips">
              {FILTERS.map(([f, label]) => (
                <button key={f} className={`chip${filter === f ? ' active' : ''}`} onClick={() => setFilter(f)}>
                  {label}
                </button>
              ))}
            </div>
          </section>
          <section className="mine">
            {shown.map(({ b, r }) => (
              <button key={b.key} className={`mine-card${r?.owned ? '' : ' none'}`} onClick={() => setOpen(b.key)}>
                <Avatar k={b.key} size={90} dim={!r?.owned} />
                <b>{b.ko}</b>
                <span className="muted small">{!r ? '' : !r.owned ? '미보유' : (r.missing[0] ?? '준비 완료')}</span>
                {r?.owned && (
                  <span className="meter">
                    <i style={{ width: `${r.percent}%` }} />
                  </span>
                )}
              </button>
            ))}
          </section>
        </>
      )}
      {sel && (
        <div className="sheet-back" onMouseDown={(e) => e.target === e.currentTarget && setOpen(null)}>
          <section className="sheet" role="dialog" aria-label={sel.ko}>
            <header className="sheet-head">
              <div className="sheet-title">
                <span>{sel.ko}</span>
                <button className="x push" aria-label="닫기" onClick={() => setOpen(null)}>
                  ×
                </button>
              </div>
            </header>
            <Toggles o={inventory?.brawlers[sel.key]} p={parts[sel.key]} change={(f) => change(sel.key, f)} />
          </section>
        </div>
      )}
    </div>
  );
}

function Toggles({ o, p, change }: { o?: OwnedBrawler; p?: Parts; change: (f: (o: OwnedBrawler) => OwnedBrawler | null) => void }) {
  if (!p) return <p className="pad muted">이 브롤러의 자료가 아직 없어요.</p>;
  const toggle = (xs: string[], x: string) => (xs.includes(x) ? xs.filter((y) => y !== x) : [...xs, x]);
  const set = (title: string, list: string[], kind: 'sp' | 'gadget' | 'gear') =>
    list.length > 0 && (
      <div>
        <h4>{title}</h4>
        <div className="row">
          {list.map((x) => (
            <button key={x} className={`chip${o?.[kind].includes(x) ? ' active' : ''}`} onClick={() => change((b) => ({ ...b, [kind]: toggle(b[kind], x) }))}>
              {x}
            </button>
          ))}
        </div>
      </div>
    );
  return (
    <div className="toggles">
      <div className="row">
        <button className={`chip${o ? ' active' : ''}`} onClick={() => change((b) => (o ? null : b))}>
          {o ? '보유 중' : '미보유'}
        </button>
        {o && (
          <select value={o.power} aria-label="파워 레벨" onChange={(e) => change((b) => ({ ...b, power: Number(e.target.value) }))}>
            {Array.from({ length: 11 }, (_, i) => 11 - i).map((n) => (
              <option key={n} value={n}>
                파워 {n}
              </option>
            ))}
          </select>
        )}
      </div>
      {o && (
        <>
          {set('스타파워', p.sp, 'sp')}
          {set('가젯', p.gadget, 'gadget')}
          {set('기어', p.gear, 'gear')}
          {p.hyper.length > 0 && (
            <div>
              <h4>하이퍼차지</h4>
              <button className={`chip${o.hyper ? ' active' : ''}`} onClick={() => change((b) => ({ ...b, hyper: !b.hyper }))}>
                {p.hyper[0]}
              </button>
            </div>
          )}
          {p.buffies && (
            <div>
              <h4>버피</h4>
              <div className="row">
                {(
                  [
                    ['gadget', '가젯'],
                    ['sp', '스타파워'],
                    ['hyper', '하이퍼차지'],
                  ] as const
                ).map(([k, label]) => (
                  <button key={k} className={`chip${o.buffies[k] ? ' active' : ''}`} onClick={() => change((b) => ({ ...b, buffies: { ...b.buffies, [k]: !b.buffies[k] } }))}>
                    {label}
                  </button>
                ))}
              </div>
            </div>
          )}
        </>
      )}
    </div>
  );
}

/** Reads the collection from the game account, once the tag (and in the app an API key) is known. */
function Connect() {
  const { roster, inventory, setInventory } = useApp();
  const { st, refresh } = useNative();
  const [tag, setTag] = useState(() => inventory?.tag || loadTag());
  const [key, setKey] = useState('');
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState('');
  const [edit, setEdit] = useState(!inventory);
  const inApp = !!native();
  const canRead = inApp || !STANDALONE;

  const read = async () => {
    const t = cleanTag(tag);
    if (!t) return setMsg('태그를 확인해 주세요. 게임 프로필에서 이름 아래에 있는 #으로 시작하는 글자예요.');
    setBusy(true);
    setMsg('');
    try {
      if (key.trim()) {
        native()?.setApiKey(key);
        setKey('');
        refresh();
      }
      saveTag(t);
      const inv = await api.player(t);
      setInventory(inv);
      setEdit(false);
      setMsg(`${inv.name}의 브롤러 ${Object.keys(inv.brawlers).length}명을 불러왔어요.`);
    } catch (e) {
      setMsg((e as Error).message);
    } finally {
      setBusy(false);
    }
  };
  const byHand = () => {
    // Starting from "everything owned" is less tapping than starting from nothing.
    setInventory({ tag: '', name: '', t: Date.now(), brawlers: {} });
    setEdit(false);
    void api.parts().then((all) =>
      setInventory({
        tag: '',
        name: '',
        t: Date.now(),
        brawlers: Object.fromEntries(
          roster.filter((b) => all[b.key]).map((b) => {
            const p = all[b.key];
            return [b.key, { power: 11, sp: [...p.sp], gadget: [...p.gadget], gear: [...p.gear], hyper: p.hyper.length > 0, buffies: { gadget: p.buffies, sp: p.buffies, hyper: p.buffies }, trophies: 0 }];
          }),
        ),
      }),
    );
  };

  if (inventory && !edit)
    return (
      <section className="page">
        <h1 className="map-title">{inventory.name || '내 브롤러'}</h1>
        <div className="row">
          {inventory.tag && (
            <button className="btn small-btn" disabled={busy} onClick={read}>
              {busy ? '불러오는 중…' : '다시 불러오기'}
            </button>
          )}
          <button className="btn ghost small-btn" onClick={() => setEdit(true)}>
            계정 바꾸기
          </button>
          <button
            className="btn ghost small-btn"
            onClick={() => {
              setInventory(null);
              setEdit(true);
              setMsg('');
            }}
          >
            지우기
          </button>
        </div>
        {msg && <p className="ok-note small">{msg}</p>}
      </section>
    );
  return (
    <section className="page">
      <h1 className="map-title">내 브롤러</h1>
      <p className="muted">가진 브롤러와 빠진 스타파워·가젯·기어·하이퍼차지·버피를 픽과 세팅 추천에 반영해요. 정보는 이 기기에만 저장돼요.</p>
      {canRead && (
        <div className="go">
          <input className="search" placeholder="플레이어 태그 (#으로 시작해요)" value={tag} autoCapitalize="characters" autoComplete="off" onChange={(e) => setTag(e.target.value)} />
          {inApp && !st?.hasKey && (
            <>
              <input className="search" type="password" placeholder="Brawl Stars API 키" value={key} autoComplete="off" onChange={(e) => setKey(e.target.value)} />
              <p className="small muted">
                developer.brawlstars.com에서 허용 IP 45.79.218.79로 만든 키를 넣어 주세요. 키는 이 앱 안에만 보관하고, 조회할 때 RoyaleAPI 중계 서버를 거쳐요.
              </p>
            </>
          )}
          <button className="btn hot" disabled={busy} onClick={read}>
            {busy ? '불러오는 중…' : '내 브롤러 불러오기'}
          </button>
          {inApp && st?.hasKey && (
            <button
              className="btn ghost small-btn"
              onClick={() => {
                native()?.setApiKey('');
                refresh();
              }}
            >
              저장한 API 키 지우기
            </button>
          )}
        </div>
      )}
      {msg && <p className="error small">{msg}</p>}
      <div className="row">
        <button className="btn ghost small-btn" onClick={byHand}>
          직접 표시하기
        </button>
        {inventory && (
          <button className="btn ghost small-btn" onClick={() => setEdit(false)}>
            취소
          </button>
        )}
      </div>
      {!canRead && <p className="small muted">웹 브라우저에서는 게임 계정을 읽을 수 없어요. 앱에서는 태그로 바로 불러올 수 있고, 여기서는 직접 표시할 수 있어요.</p>}
    </section>
  );
}
