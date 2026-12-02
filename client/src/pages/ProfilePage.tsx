import { useState } from 'react';
import { t } from '../../../shared/i18n.ts';
import { Art } from '../components/Art.tsx';
import { ago } from '../App.tsx';
import { api } from '../lib/api.ts';
import { profileIconUrl } from '../lib/images.ts';
import { addFriend, type Friend, loadParty, type Party, removeFriend, toggleFriend } from '../lib/party.ts';
import { useApp } from '../lib/store.tsx';

/** The player's picture: the game's profile icon once the account is loaded, otherwise a plain figure. */
export function ProfileIcon({ size }: { size: number }) {
  const { inventory } = useApp();
  const [failed, setFailed] = useState<number | null>(null);
  const id = inventory?.profile?.icon ?? null;
  if (id && failed !== id) return <img className="profile-icon" src={profileIconUrl(id)} alt="" width={size} height={size} onError={() => setFailed(id)} />;
  const letter = inventory?.name?.trim().slice(0, 1);
  return (
    <span className="profile-icon blank" style={{ width: size, height: size, fontSize: size * 0.46 }} aria-hidden>
      {letter || (
        <svg viewBox="0 0 24 24" width={size * 0.56} height={size * 0.56}>
          <path fill="none" stroke="currentColor" strokeWidth={2.1} strokeLinecap="round" d="M12 12.2a3.8 3.8 0 1 0 0-7.6 3.8 3.8 0 0 0 0 7.6ZM4.8 20a7.2 7.2 0 0 1 14.4 0" />
        </svg>
      )}
    </span>
  );
}

/** Who is playing: the game account as the game shows it, and how the collection stands. */
export function ProfilePage() {
  const { inventory, setInventory, roster, name } = useApp();
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState('');

  if (!inventory)
    return (
      <div className="page">
        <section className="profile-head">
          <ProfileIcon size={88} />
          <h1 className="map-title">{t('프로필', 'Profile')}</h1>
        </section>
        <section className="panel empty">
          <p>{t('플레이어 태그로 계정을 불러오면 트로피와 레벨, 가진 브롤러가 여기에 나와요.', 'Load your account with your player tag to see your trophies, level and brawlers here.')}</p>
          <a className="btn hot" href="#mine">
            {t('계정 불러오기', 'Load my account')}
          </a>
        </section>
      </div>
    );

  const p = inventory.profile;
  const owned = Object.entries(inventory.brawlers);
  const maxed = owned.filter(([, b]) => b.power >= 11).length;
  const best = [...owned].sort((a, b) => b[1].trophies - a[1].trophies).slice(0, 3);
  const reload = async () => {
    setBusy(true);
    setMsg('');
    try {
      setInventory(await api.player(inventory.tag));
      setMsg(t('새로 불러왔어요.', 'Loaded again.'));
    } catch (e) {
      setMsg((e as Error).message);
    } finally {
      setBusy(false);
    }
  };
  const stats: [string, number][] = p
    ? [
        [t('트로피', 'Trophies'), p.trophies],
        [t('최고 트로피', 'Highest trophies'), p.best],
        [t('레벨', 'Level'), p.level],
        [t('3대3 승리', '3v3 wins'), p.wins3v3],
        [t('솔로 승리', 'Solo wins'), p.winsSolo],
        [t('듀오 승리', 'Duo wins'), p.winsDuo],
      ]
    : [];

  return (
    <div className="page profile-page">
      <section className="profile-head">
        <ProfileIcon size={88} />
        <div>
          <h1 className="map-title">{inventory.name || t('내 계정', 'My account')}</h1>
          <p className="muted">
            {inventory.tag ? `#${inventory.tag}` : t('직접 표시한 브롤러', 'Brawlers marked by hand')}
            {p?.club && ` · ${p.club}`}
          </p>
        </div>
      </section>

      {p ? (
        <dl className="profile-stats">
          {stats.map(([label, n]) => (
            <div key={label}>
              <dt>{label}</dt>
              <dd>{n.toLocaleString()}</dd>
            </div>
          ))}
        </dl>
      ) : (
        inventory.tag && <p className="muted">{t('다시 불러오면 트로피와 레벨도 나와요.', 'Load again to see the trophies and level too.')}</p>
      )}

      <section className="panel">
        <header className="panel-head">
          <h3>{t('브롤러', 'Brawlers')}</h3>
          <span className="muted small">
            {t(`${roster.length}명 중 ${owned.length}명 보유 · 파워 11 ${maxed}명`, `${owned.length} of ${roster.length} owned · ${maxed} at power 11`)}
          </span>
        </header>
        {best.length > 0 && best[0][1].trophies > 0 && (
          <div className="strip profile-best">
            {best.map(([key, b], i) => (
              <a key={key} className="poster" href="#mine" style={{ textDecoration: 'none' }}>
                <span className="poster-rank">{i + 1}</span>
                <Art k={key} />
                <span className="poster-name">{name(key)}</span>
                <span className="poster-sub">{t(`트로피 ${b.trophies.toLocaleString()}`, `${b.trophies.toLocaleString()} trophies`)}</span>
              </a>
            ))}
          </div>
        )}
      </section>

      {inventory.tag && <PartyPanel />}

      <div className="row">
        {inventory.tag && (
          <button className="btn primary" disabled={busy} onClick={reload}>
            {busy ? t('불러오는 중…', 'Loading…') : t('다시 불러오기', 'Load again')}
          </button>
        )}
        <a className="btn" href="#mine">
          {t('내 브롤러 보기', 'See my brawlers')}
        </a>
        <a className="btn ghost" href="#data">
          {t('설정', 'Settings')}
        </a>
      </div>
      <p className="muted small">
        {t(`${ago(inventory.t)}에 불러옴 · 이 기기에만 저장돼요.`, `Loaded ${ago(inventory.t)} · kept on this device only.`)}
      </p>
      {msg && <p className="ok-note small">{msg}</p>}
    </div>
  );
}

/** Friends found in team ranked games, and who of them is in the party now. */
function PartyPanel() {
  const { party, setParty, refreshParty } = useApp();
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState('');
  const [tag, setTag] = useState('');
  const find = async () => {
    setBusy(true);
    setMsg('');
    const err = await refreshParty(true);
    setBusy(false);
    setMsg(err || (loadParty().friends.length ? '' : t('최근 경기에서 같이 한 친구를 찾지 못했어요.', 'No friends found in recent games.')));
  };
  const change = (p: Party | null) => {
    if (!p) return setMsg(t('태그를 확인해 주세요.', 'Please check the tag.'));
    setParty(p);
    void refreshParty().then((e) => e && setMsg(e));
  };
  const label = (f: Friend) => f.name || `#${f.tag}`;
  return (
    <section className="panel party">
      <header className="panel-head">
        <h3>{t('함께하는 친구', 'Friends I team up with')}</h3>
        <span className="muted small">
          {t(
            '팀 경쟁전을 같이 한 기록에서 자동으로 찾아요. 파티에 넣은 친구 차례에는 그 친구가 가진 브롤러로 추천하고 세팅도 그 친구 것으로 골라요.',
            'Found by themselves in the team ranked games you played together. On the turn of a friend in the party, the advice uses what that friend owns, loadouts too.',
          )}
        </span>
        <button className="btn push small-btn" disabled={busy} onClick={find}>
          {busy ? t('찾는 중…', 'Looking…') : t('최근 경기에서 찾기', 'Find in recent games')}
        </button>
      </header>
      {party.friends.length > 0 ? (
        <ul className="friends">
          {party.friends.map((f) => (
            <li key={f.tag} className={f.on ? 'on' : ''}>
              <span className="friend-who">
                <b>{label(f)}</b>
                <span className="muted small">
                  #{f.tag}
                  {f.games > 0 && t(` · 같이 ${f.games}판, 팀 경쟁전 ${f.teamRanked}판`, ` · ${f.games} games together, ${f.teamRanked} team ranked`)}
                  {f.on && (f.inv ? t(` · 브롤러 ${Object.keys(f.inv.brawlers).length}명`, ` · ${Object.keys(f.inv.brawlers).length} brawlers`) : t(' · 브롤러 불러오는 중', ' · loading brawlers'))}
                </span>
              </span>
              <button className={`chip${f.on ? ' active' : ''}`} aria-pressed={f.on} onClick={() => change(toggleFriend(party, f.tag))}>
                {f.on ? t('파티에 있음', 'In the party') : t('파티에 넣기', 'Add to party')}
              </button>
              <button className="x" aria-label={t('지우기', 'Remove')} onClick={() => setParty(removeFriend(party, f.tag))}>
                ×
              </button>
            </li>
          ))}
        </ul>
      ) : (
        <p className="muted small">{t('아직 없어요. 친구와 팀 경쟁전을 한 판 한 뒤 찾아 보세요.', 'None yet. Play one team ranked game with a friend, then look again.')}</p>
      )}
      <div className="row">
        <input className="search grow" placeholder={t('친구 태그로 추가 (#…)', 'Add a friend by tag (#…)')} value={tag} autoCapitalize="characters" autoComplete="off" onChange={(e) => setTag(e.target.value)} />
        <button
          className="btn small-btn"
          onClick={() => {
            change(addFriend(party, tag));
            setTag('');
          }}
        >
          {t('추가', 'Add')}
        </button>
      </div>
      <p className="muted small">
        {t(
          '공식 API에는 친구 목록이 없어서 경기 기록을 써요. 마지막 팀 경쟁전이 40분 안이면 그 팀원이 자동으로 파티에 들어가요.',
          'The official API has no friends list, so the battle log is used. If the last team ranked game was less than 40 minutes ago, its teammates join the party by themselves.',
        )}
      </p>
      {msg && <p className="error small">{msg}</p>}
    </section>
  );
}
