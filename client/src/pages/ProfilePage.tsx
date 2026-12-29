import { useEffect, useState } from 'react';
import { t } from '../../../shared/i18n.ts';
import { Art } from '../components/Art.tsx';
import { Avatar } from '../components/Avatar.tsx';
import { Stat } from '../components/Charts.tsx';
import { ago } from '../App.tsx';
import { ProfileIcon } from '../components/ProfileIcon.tsx';
import { Collection, Connect } from './MinePage.tsx';
import { addFriend, type Friend, loadParty, type Party, removeFriend, toggleFriend } from '../lib/party.ts';
import { api } from '../lib/api.ts';
import { askHref } from '../lib/dapty.ts';
import { pct, useApp } from '../lib/store.tsx';
import type { UpgradePick } from '../../../shared/types.ts';

/** My profile: the game account as the game shows it, the player's brawlers, and the friends in the party. */
export function ProfilePage() {
  const { inventory, roster, name } = useApp();

  if (!inventory)
    return (
      <div className="page">
        <section className="profile-head">
          <ProfileIcon size={88} />
          <h1 className="map-title">{t('내 프로필', 'My profile')}</h1>
        </section>
        <Connect bare />
      </div>
    );

  const p = inventory.profile;
  const owned = Object.entries(inventory.brawlers);
  const maxed = owned.filter(([, b]) => b.power >= 11).length;
  const best = [...owned].sort((a, b) => b[1].trophies - a[1].trophies).slice(0, 3);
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
        <div className="stats profile-stats">
          {stats.map(([label, n], i) => (
            <Stat key={label} label={label} value={n.toLocaleString()} focus={i === 0} />
          ))}
        </div>
      ) : (
        inventory.tag && <p className="muted">{t('다시 불러오면 트로피와 레벨도 나와요.', 'Load again to see the trophies and level too.')}</p>
      )}
      <Connect bare />

      <UpgradePanel />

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
              <div key={key} className="poster">
                <span className="poster-rank">{i + 1}</span>
                <Art k={key} />
                <span className="poster-name">{name(key)}</span>
                <span className="poster-sub">{t(`트로피 ${b.trophies.toLocaleString()}`, `${b.trophies.toLocaleString()} trophies`)}</span>
              </div>
            ))}
          </div>
        )}
        <Collection />
      </section>

      {inventory.tag && <PartyPanel />}

      <p className="muted small">
        {t(`${ago(inventory.t)}에 불러옴 · 이 기기에만 저장돼요.`, `Loaded ${ago(inventory.t)} · kept on this device only.`)}
      </p>
    </div>
  );
}

/** Which brawler to raise to power 11 next, with the plain figures behind each pick. */
function UpgradePanel() {
  const { inventory, mains, name, mapName } = useApp();
  const [picks, setPicks] = useState<UpgradePick[] | null>(null);
  useEffect(() => {
    if (!inventory) return;
    let on = true;
    api
      .upgrades(inventory, mains)
      .then((p) => on && setPicks(p))
      .catch(() => on && setPicks(null));
    return () => {
      on = false;
    };
  }, [inventory, mains]);
  if (!inventory || !picks) return null;
  return (
    <section className="panel upgrade">
      <header className="panel-head">
        <h3>{t('다음 만렙 추천', 'Raise to power 11 next')}</h3>
        <span className="muted small">
          {t(
            '파워 11이 아닌 내 브롤러 중 요즘 메타, 지금 경쟁전 맵에서 강한 정도, 승률 순이에요. 선호 브롤러는 더 쳐줘요.',
            'Your brawlers below power 11, by the current meta, how strong they are on the current ranked maps, and win rate. Ones you like count extra.',
          )}
        </span>
      </header>
      {picks.length ? (
        <ol className="upgrades">
          {picks.map((p, i) => (
            <li key={p.brawler}>
              <span className="up-rank">{i + 1}</span>
              <Avatar k={p.brawler} size={52} />
              <div className="up-text">
                <b>
                  {name(p.brawler)}
                  {p.liked && <span className="up-liked"> ★</span>}
                </b>
                <span className="up-power">{t(`파워 ${p.power} → 11`, `Power ${p.power} → 11`)}</span>
                <span className="up-figs">
                  {t(`통산 ${p.games.toLocaleString()}판 · 승률 ${pct(p.winRate)} · 픽률 ${pct(p.pickRate)}`, `${p.games.toLocaleString()} games · ${pct(p.winRate)} won · picked ${pct(p.pickRate)}`)}
                </span>
                {p.maps.length > 0 && (
                  <span className="up-figs">
                    {t(`강한 맵 ${p.maps.length}개: `, `Strong on ${p.maps.length} maps: `)}
                    {p.maps.slice(0, 3).map(mapName).join(', ')}
                    {p.maps.length > 3 && t(` 외 ${p.maps.length - 3}개`, ` and ${p.maps.length - 3} more`)}
                  </span>
                )}
              </div>
            </li>
          ))}
        </ol>
      ) : (
        <p className="muted">{t('가진 브롤러가 모두 파워 11이에요.', 'All your brawlers are at power 11.')}</p>
      )}
      <a className="btn mt" href={askHref(t('내 계정 분석해줘', 'Review my account'))}>
        {t('댑티에게 계정 분석받기', 'Have Dapty review my account')}
      </a>
    </section>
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
