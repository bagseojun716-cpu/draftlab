import { useEffect, useState } from 'react';
import { t } from '../../../shared/i18n.ts';
import { ago } from '../App.tsx';
import { Avatar } from '../components/Avatar.tsx';
import { StartCard, useNative } from '../components/StartCard.tsx';
import { type Board, compact, EMPTY } from '../lib/board.ts';
import { native } from '../lib/native.ts';
import { friendsOn } from '../lib/party.ts';
import { useApp } from '../lib/store.tsx';

const readBoard = (): Board => {
  try {
    return { ...EMPTY, ...JSON.parse(localStorage.getItem('draftlab.board') ?? '{}') } as Board;
  } catch {
    return EMPTY;
  }
};

/**
 * The draft tab inside the Android app. The draft itself happens in the window over the game, so this tab is
 * where it is started and watched: the start button, the last ban/pick screen read, the player's brawlers
 * and friends, and the phone settings the window needs.
 */
export function AppDraftPage({ visible }: { visible: boolean }) {
  const { st, refresh } = useNative();
  const { inventory, party } = useApp();
  const running = !!st?.running;
  const [board, setBoard] = useState(readBoard);
  // While the window over the game reads, the screen and the board it fills come in here every second or so.
  useEffect(() => {
    if (!visible) return;
    setBoard(readBoard());
    const id = setInterval(() => {
      if (document.hidden) return;
      refresh();
      setBoard(readBoard());
    }, 1500);
    return () => clearInterval(id);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [visible]);
  const n = native();
  const friends = friendsOn(party);

  return (
    <div className="page app-draft">
      <h1 className="map-title">{t('드래프트', 'Draft')}</h1>
      <StartCard hasCollection={!!inventory} />

      <LiveScreen running={running} frameAt={st?.frameAt ?? 0} board={board} />

      <section className="panel app-row">
        <header className="panel-head">
          <h3>{t('내 브롤러', 'My brawlers')}</h3>
          <span className="muted small">
            {inventory
              ? t(`${inventory.name || '내 계정'} · 브롤러 ${Object.keys(inventory.brawlers).length}명 · ${ago(inventory.t)}에 불러옴`, `${inventory.name || t('내 계정', 'My account')} · ${Object.keys(inventory.brawlers).length} brawlers · loaded ${ago(inventory.t)}`)
              : t('가진 브롤러와 빠진 스타파워·가젯·기어·하이퍼차지·버피를 추천에 반영해요.', 'Your brawlers and the parts you lack count in the advice.')}
          </span>
        </header>
        <div className="row">
          <a className={`btn ${inventory ? 'primary' : 'hot'}`} href="#profile">
            {inventory ? t('내 브롤러 보기', 'See my brawlers') : t('내 브롤러 불러오기', 'Load my brawlers')}
          </a>
          <a className="btn" href="#profile">
            {friends.length ? t(`파티: ${friends.map((f) => f.name || `#${f.tag}`).join(', ')}`, `Party: ${friends.map((f) => f.name || `#${f.tag}`).join(', ')}`) : t('함께하는 친구', 'Friends')}
          </a>
        </div>
      </section>

      <section className="panel app-row">
        <header className="panel-head">
          <h3>{t('설정', 'Settings')}</h3>
        </header>
        <div className="row">
          {n && (
            <>
              <button className="btn" onClick={() => n.openOverlaySettings()}>
                {t('다른 앱 위에 표시', 'Draw over other apps')}
              </button>
              <button className="btn" onClick={() => n.openAppInfo()}>
                {t('앱 정보', 'App info')}
              </button>
            </>
          )}
          <a className="btn" href="#data">
            {t('언어·자료 설정', 'Language and data')}
          </a>
        </div>
      </section>
    </div>
  );
}

/** The last ban/pick screen the window over the game has read, and what it made of it. */
function LiveScreen({ running, frameAt, board }: { running: boolean; frameAt: number; board: Board }) {
  const { name, mapName } = useApp();
  const [broken, setBroken] = useState(0);
  const shown = running && frameAt > 0 && broken !== frameAt;
  const team = (keys: (string | null)[], struck = false) =>
    keys.map((k, i) => (k ? <Avatar key={i} k={k} size={34} struck={struck} /> : <span key={i} className="live-empty-slot" />));
  const read = compact(board.ally).length + compact(board.enemy).length + compact(board.bans).length > 0;
  return (
    <section className="panel live">
      <header className="panel-head">
        <h3>{t('실시간 화면', 'Live screen')}</h3>
        <span className="muted small">
          {!running
            ? t('게임 위에서 시작하면 읽은 밴/픽 화면이 여기에 보여요.', 'Once started over the game, the ban/pick screen it reads shows here.')
            : frameAt
              ? t(`마지막으로 읽은 밴/픽 화면 · ${ago(frameAt)}`, `Last ban/pick screen read · ${ago(frameAt)}`)
              : t('경쟁전 밴/픽 화면을 기다리는 중이에요.', 'Waiting for the ranked ban/pick screen.')}
        </span>
      </header>
      <div className="live-shot">
        {shown ? <img src={`/__frame?at=${frameAt}`} alt={t('마지막으로 읽은 게임 화면', 'The last game screen read')} onError={() => setBroken(frameAt)} /> : <span>{running ? t('밴/픽 화면 대기 중', 'Waiting') : t('꺼져 있음', 'Off')}</span>}
      </div>
      {read && (
        <div className="live-board small">
          <span className="live-map">{board.map ? mapName(board.map) : t('맵 읽는 중', 'Reading the map')}</span>
          <span className="live-team">
            <b>{t('우리', 'Ours')}</b>
            {team(board.ally)}
          </span>
          <span className="live-team">
            <b>{t('상대', 'Enemy')}</b>
            {team(board.enemy)}
          </span>
          <span className="live-team">
            <b>{t('밴', 'Bans')}</b>
            {team(board.bans, true)}
          </span>
          {board.mySeat !== null && board.ally[board.mySeat] && <span className="muted">{t(`내 픽: ${name(board.ally[board.mySeat]!)}`, `My pick: ${name(board.ally[board.mySeat]!)}`)}</span>}
        </div>
      )}
    </section>
  );
}
