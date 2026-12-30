import { useEffect, useMemo, useState } from 'react';
import { gearName } from '../../../shared/engine/loadout.ts';
import { gameName, getLang, t } from '../../../shared/i18n.ts';
import { cleanTag, type Inventory, type OwnedBrawler, lent, type Readiness, readiness } from '../../../shared/engine/inventory.ts';
import { Avatar } from '../components/Avatar.tsx';
import { ProfileIcon } from '../components/ProfileIcon.tsx';
import { SplitBar } from '../components/Charts.tsx';
import { useNative } from '../components/StartCard.tsx';
import { api } from '../lib/api.ts';
import { loadInventory, loadTag, saveTag } from '../lib/collection.ts';
import { STANDALONE } from '../lib/mode.ts';
import { native } from '../lib/native.ts';
import { matchesQuery, useApp } from '../lib/store.tsx';

type Parts = { sp: string[]; gadget: string[]; gear: string[]; hyper: string[]; buffies: boolean };
type Filter = 'all' | 'ready' | 'part' | 'none';
const FILTERS: [Filter, string][] = [
  ['all', t('전체', 'All')],
  ['ready', t('준비 완료', 'Ready')],
  ['part', t('빠진 것 있음', 'Something missing')],
  ['none', t('미보유', 'Not owned')],
];

/** The player's own brawlers, read from the game account or marked by hand: counts, filters and the grid. */
export function Collection() {
  const { roster, inventory, setInventory, name } = useApp();
  const [filter, setFilter] = useState<Filter>('all');
  const [q, setQ] = useState('');
  const [open, setOpen] = useState<string | null>(null);
  const [parts, setParts] = useState<Record<string, Parts>>({});
  const [free, setFree] = useState<string[]>([]);
  useEffect(() => {
    api
      .free()
      .then(setFree)
      .catch(() => {});
    api
      .parts()
      .then(setParts)
      .catch(() => {});
  }, []);

  const rows = useMemo(
    () =>
      roster
        .map((b) => ({ b, r: inventory && Object.keys(parts).length ? readiness(inventory, b.key) : null }))
        .sort((x, y) => (y.r?.percent ?? 0) - (x.r?.percent ?? 0) || name(x.b.key).localeCompare(name(y.b.key), getLang())),
    [roster, inventory, parts, name],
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

  const known = free.filter((k) => roster.some((b) => b.key === k));
  const sel = open ? roster.find((b) => b.key === open) : null;
  return (
    <>
      {inventory && (
        <>
          <section className="page">
            <div className="mine-num">
              <b>{Object.keys(inventory.brawlers).length}</b>
              <span>
                {t(`/ ${roster.length}명 보유`, `/ ${roster.length} owned`)}
              </span>
            </div>
            {Object.keys(parts).length > 0 && (
              <SplitBar
                name={t('브롤러 준비 상태', 'How ready my brawlers are')}
                parts={[
                  { label: t(`준비 완료 ${count('ready')}명`, `${count('ready')} ready`), value: count('ready') },
                  { label: t(`빠진 것 있음 ${count('part')}명`, `${count('part')} with something missing`), value: count('part') },
                  { label: t(`미보유 ${count('none')}명`, `${count('none')} not owned`), value: count('none') },
                ]}
              />
            )}
            {known.length > 0 && (
              <div className="free-six">
                <h3>{t('이번 시즌 무료 만렙', 'Free at power 11 this season')}</h3>
                <p className="small muted">{t('경쟁전에서 누구나 쓸 수 있어서 픽 추천에도 넣어요.', 'Everybody can use them in ranked, so the pick advice counts them in.')}</p>
                <ul>
                  {known.map((k) => (
                    <li key={k}>
                      <Avatar k={k} size={48} />
                      <span>{name(k)}</span>
                    </li>
                  ))}
                </ul>
              </div>
            )}
            <input className="search" placeholder={t('이름이나 초성으로 찾기', 'Find by name')} value={q} onChange={(e) => setQ(e.target.value)} />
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
                <b>{name(b.key)}</b>
                <span className="muted small">{!r ? '' : !r.owned ? t('미보유', 'Not owned') : (r.missing[0] ?? t('준비 완료', 'Ready'))}</span>
                {inventory && Object.keys(parts).length > 0 && free.includes(b.key) && lent(inventory, b.key) && <span className="small free-tag">{t('경쟁전 무료', 'Free in ranked')}</span>}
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
          <section className="sheet" role="dialog" aria-label={name(sel.key)}>
            <header className="sheet-head">
              <div className="sheet-title">
                <span>{name(sel.key)}</span>
                <button className="x push" aria-label={t('닫기', 'Close')} onClick={() => setOpen(null)}>
                  ×
                </button>
              </div>
            </header>
            <Toggles o={inventory?.brawlers[sel.key]} p={parts[sel.key]} change={(f) => change(sel.key, f)} />
          </section>
        </div>
      )}
    </>
  );
}

function Toggles({ o, p, change }: { o?: OwnedBrawler; p?: Parts; change: (f: (o: OwnedBrawler) => OwnedBrawler | null) => void }) {
  if (!p) return <p className="pad muted">{t('이 브롤러의 자료가 아직 없어요.', 'No data for this brawler yet.')}</p>;
  const toggle = (xs: string[], x: string) => (xs.includes(x) ? xs.filter((y) => y !== x) : [...xs, x]);
  const set = (title: string, list: string[], kind: 'sp' | 'gadget' | 'gear') =>
    list.length > 0 && (
      <div>
        <h4>{title}</h4>
        <div className="row">
          {list.map((x) => (
            <button key={x} className={`chip${o?.[kind].includes(x) ? ' active' : ''}`} onClick={() => change((b) => ({ ...b, [kind]: toggle(b[kind], x) }))}>
              {kind === 'gear' ? gearName(x) : gameName(x)}
            </button>
          ))}
        </div>
      </div>
    );
  return (
    <div className="toggles">
      <div className="row">
        <button className={`chip${o ? ' active' : ''}`} onClick={() => change((b) => (o ? null : b))}>
          {o ? t('보유 중', 'Owned') : t('미보유', 'Not owned')}
        </button>
        {o && (
          <select value={o.power} aria-label={t('파워 레벨', 'Power level')} onChange={(e) => change((b) => ({ ...b, power: Number(e.target.value) }))}>
            {Array.from({ length: 11 }, (_, i) => 11 - i).map((n) => (
              <option key={n} value={n}>
                {t(`파워 ${n}`, `Power ${n}`)}
              </option>
            ))}
          </select>
        )}
      </div>
      {o && (
        <>
          {set(t('스타파워', 'Star powers'), p.sp, 'sp')}
          {set(t('가젯', 'Gadgets'), p.gadget, 'gadget')}
          {set(t('기어', 'Gears'), p.gear, 'gear')}
          {p.hyper.length > 0 && (
            <div>
              <h4>{t('하이퍼차지', 'Hypercharge')}</h4>
              <button className={`chip${o.hyper ? ' active' : ''}`} onClick={() => change((b) => ({ ...b, hyper: !b.hyper }))}>
                {gameName(p.hyper[0])}
              </button>
            </div>
          )}
          {p.buffies && (
            <div>
              <h4>{t('버피', 'Buffies')}</h4>
              <div className="row">
                {(
                  [
                    ['gadget', t('가젯', 'Gadget')],
                    ['sp', t('스타파워', 'Star power')],
                    ['hyper', t('하이퍼차지', 'Hypercharge')],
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

/**
 * Reads the collection from the game account, once the tag (and in the app an API key) is known.
 * `bare`: inside the profile page, which has its own title.
 */
/** The accounts loaded on this device before: one tap puts one in use. */
function Accounts({ onPick, busy }: { onPick: (tag: string) => void; busy: boolean }) {
  const { accounts, inventory, forgetAccount } = useApp();
  if (!accounts.length || (accounts.length === 1 && accounts[0].inv.tag === inventory?.tag)) return null;
  return (
    <div className="accounts" role="list" aria-label={t('이 기기에 저장된 계정', 'Accounts saved on this device')}>
      {accounts.map(({ inv }) => {
        const on = inv.tag === inventory?.tag;
        const label = inv.name || `#${inv.tag}`;
        return (
          <div key={inv.tag} role="listitem" className={`account${on ? ' on' : ''}`}>
            <button className="account-pick" disabled={on || busy} aria-current={on || undefined} onClick={() => onPick(inv.tag)}>
              <ProfileIcon size={40} inv={inv} />
              <span className="account-text">
                <b>{label}</b>
                <small>{on ? t('사용 중', 'In use') : inv.profile ? t(`트로피 ${inv.profile.trophies.toLocaleString()}`, `${inv.profile.trophies.toLocaleString()} trophies`) : `#${inv.tag}`}</small>
              </span>
            </button>
            {!on && (
              <button className="account-x" aria-label={t(`${label} 목록에서 빼기`, `Remove ${label} from the list`)} onClick={() => forgetAccount(inv.tag)}>
                <svg viewBox="0 0 24 24" width="14" height="14" aria-hidden>
                  <path d="M6 6l12 12M18 6 6 18" stroke="currentColor" strokeWidth="2.4" strokeLinecap="round" />
                </svg>
              </button>
            )}
          </div>
        );
      })}
    </div>
  );
}

export function Connect({ bare = false }: { bare?: boolean }) {
  const { roster, inventory, setInventory, switchAccount, forgetAccount } = useApp();
  const { st, refresh } = useNative();
  const [tag, setTag] = useState(() => inventory?.tag || loadTag());
  const [key, setKey] = useState('');
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState('');
  const [edit, setEdit] = useState(!inventory);
  const inApp = !!native();
  const canRead = inApp || !STANDALONE;

  const read = async () => {
    const clean = cleanTag(tag);
    if (!clean) return setMsg(t('태그를 확인해 주세요. 게임 프로필에서 이름 아래에 있는 #으로 시작하는 글자예요.', 'Please check the tag: the letters starting with # under your name in the game profile.'));
    setBusy(true);
    setMsg('');
    try {
      if (key.trim()) {
        native()?.setApiKey(key);
        setKey('');
        refresh();
      }
      saveTag(clean);
      const inv = await api.player(clean);
      setInventory(inv);
      setEdit(false);
      setMsg(t(`${inv.name}의 브롤러 ${Object.keys(inv.brawlers).length}명을 불러왔어요.`, `Loaded ${Object.keys(inv.brawlers).length} brawlers of ${inv.name}.`));
    } catch (e) {
      setMsg((e as Error).message);
    } finally {
      setBusy(false);
    }
  };
  /** Puts a saved account in use at once, then reads it again in the background where that is possible. */
  const pick = async (next: string) => {
    switchAccount(next);
    setTag(next);
    setEdit(false);
    setMsg('');
    if (!canRead) return;
    setBusy(true);
    try {
      const inv = await api.player(next);
      if (loadInventory()?.tag !== next) return;
      setInventory(inv);
      setMsg(t(`${inv.name} 계정으로 바꿨어요.`, `Switched to ${inv.name}.`));
    } catch (e) {
      setMsg(t(`저장해 둔 정보로 바꿨어요. 새로 불러오지는 못했어요: ${(e as Error).message}`, `Switched to the saved copy; it could not be loaded again: ${(e as Error).message}`));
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
        {!bare && <h1 className="map-title">{inventory.name || t('내 브롤러', 'My brawlers')}</h1>}
        <Accounts onPick={pick} busy={busy} />
        <div className="row">
          {inventory.tag && (
            <button className="btn small-btn" disabled={busy} onClick={read}>
              {busy ? t('불러오는 중…', 'Loading…') : t('다시 불러오기', 'Load again')}
            </button>
          )}
          <button className="btn ghost small-btn" onClick={() => setEdit(true)}>
            {t('다른 계정 추가', 'Add another account')}
          </button>
          <button
            className="btn ghost small-btn"
            onClick={() => {
              const gone = inventory.tag;
              setInventory(null);
              if (gone) forgetAccount(gone);
              setEdit(true);
              setMsg('');
            }}
          >
            {t('이 계정 지우기', 'Remove this account')}
          </button>
        </div>
        {msg && <p className="ok-note small">{msg}</p>}
      </section>
    );
  return (
    <section className="page">
      {!bare && <h1 className="map-title">{t('내 브롤러', 'My brawlers')}</h1>}
      <p className="muted">
        {t(
          '가진 브롤러와 빠진 스타파워·가젯·기어·하이퍼차지·버피를 픽과 세팅 추천에 반영해요. 정보는 이 기기에만 저장돼요.',
          'The brawlers you own, and the star powers, gadgets, gears, hypercharges and buffies you lack, count in the pick and loadout advice. It is kept on this device only.',
        )}
      </p>
      <Accounts onPick={pick} busy={busy} />
      {canRead && (
        <div className="go">
          <input className="search" placeholder={t('플레이어 태그 (#으로 시작해요)', 'Player tag (starts with #)')} value={tag} autoCapitalize="characters" autoComplete="off" onChange={(e) => setTag(e.target.value)} />
          {inApp && !st?.hasKey && (
            <>
              <input className="search" type="password" placeholder={t('Brawl Stars API 키', 'Brawl Stars API key')} value={key} autoComplete="off" onChange={(e) => setKey(e.target.value)} />
              <p className="small muted">
                {t(
                  'developer.brawlstars.com에서 허용 IP 45.79.218.79로 만든 키를 넣어 주세요. 키는 이 앱 안에만 보관하고, 조회할 때 RoyaleAPI 중계 서버를 거쳐요.',
                  'Enter a key made at developer.brawlstars.com that allows the IP 45.79.218.79. The key stays inside this app, and lookups go through the RoyaleAPI relay.',
                )}
              </p>
            </>
          )}
          <button className="btn hot" disabled={busy} onClick={read}>
            {busy ? t('불러오는 중…', 'Loading…') : t('내 브롤러 불러오기', 'Load my brawlers')}
          </button>
          {inApp && st?.hasKey && (
            <button
              className="btn ghost small-btn"
              onClick={() => {
                native()?.setApiKey('');
                refresh();
              }}
            >
              {t('저장한 API 키 지우기', 'Forget the saved API key')}
            </button>
          )}
        </div>
      )}
      {msg && <p className="error small">{msg}</p>}
      <div className="row">
        <button className="btn ghost small-btn" onClick={byHand}>
          {t('직접 표시하기', 'Mark them myself')}
        </button>
        {inventory && (
          <button className="btn ghost small-btn" onClick={() => setEdit(false)}>
            {t('취소', 'Cancel')}
          </button>
        )}
      </div>
      {!canRead && (
        <p className="small muted">
          {t(
            '웹 브라우저에서는 게임 계정을 읽을 수 없어요. 앱에서는 태그로 바로 불러올 수 있고, 여기서는 직접 표시할 수 있어요.',
            'A web browser cannot read a game account. The app loads it from the tag; here you can mark your brawlers yourself.',
          )}
        </p>
      )}
    </section>
  );
}
