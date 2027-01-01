import { t } from '../../../shared/i18n.ts';
import { useEffect, useRef, useState } from 'react';
import type { Side } from '../../../shared/types.ts';
import { BrawlerPicker } from '../components/BrawlerPicker.tsx';
import { CapturePanel, type Launch } from '../components/CapturePanel.tsx';
import { ErrorBoundary } from '../components/ErrorBoundary.tsx';
import { LoadoutPanel } from '../components/LoadoutPanel.tsx';
import { MapCard } from '../components/MapCard.tsx';
import { Reactor } from '../components/Reactor.tsx';
import { type RecKind, RecList } from '../components/RecList.tsx';
import { Stage } from '../components/Stage.tsx';
import { teachTitle } from '../lib/mapTitle.ts';
import { native } from '../lib/native.ts';
import { useApp } from '../lib/store.tsx';
import { type Slot, useDraft } from '../lib/useDraft.ts';

const TABS: [RecKind, string][] = [
  ['pick', t('픽', 'Pick')],
  ['ban', t('밴', 'Ban')],
  ['threat', t('상대 예상', 'Enemy likely')],
];

/** Whose collection the pick advice is for, and a quick way to say which friend picks next. */
function PartyLine({ d }: { d: ReturnType<typeof useDraft> }) {
  const next = d.turnSeat;
  if (next < 0) return null;
  const o = d.turnOwner;
  const label = (f: { name: string; tag: string }) => f.name || `#${f.tag}`;
  return (
    <div className="party-line small">
      <span>
        {o?.who === 'me'
          ? t('내 브롤러 기준 추천', 'Advice for my brawlers')
          : o?.who === 'friend'
            ? o.friend.inv
              ? t(`${label(o.friend)}님의 브롤러 기준 추천`, `Advice for ${label(o.friend)}’s brawlers`) + (o.guessed ? ` (${t('추측', 'guessed')})` : '')
              : t(`${label(o.friend)}님 차례 · 보유 브롤러를 불러오는 중`, `${label(o.friend)}’s turn · loading their brawlers`)
            : t('다음 픽은 누구인가요?', 'Who picks next?')}
      </span>
      {d.partyOn.map((f) => (
        <button key={f.tag} className={`chip${o?.who === 'friend' && o.friend.tag === f.tag ? ' active' : ''}`} onClick={() => d.setOwner(next, f.tag)}>
          {label(f)}
        </button>
      ))}
    </div>
  );
}

export function DraftPage({ visible }: { visible: boolean }) {
  const { maps, modes, name, mapName, modeName } = useApp();
  const d = useDraft();
  const { board, analysis, edit, setBoard, banPhase, prep } = d;
  const [active, setActive] = useState<Slot | null>(null);
  const [tab, setTab] = useState<RecKind | null>(null);
  const [manual, setManual] = useState(false);
  const [launch, setLaunch] = useState<Launch>({ start: null, live: false, status: '' });
  const mapBox = useRef<HTMLSelectElement>(null);
  /** Started by hand: once the map is chosen, the first slot opens by itself. */
  const byHand = useRef(false);
  const startByHand = () => {
    byHand.current = true;
    mapBox.current?.scrollIntoView({ block: 'center' });
    mapBox.current?.focus();
    try {
      mapBox.current?.showPicker();
    } catch {
      /* older browsers: the box has the focus, one more tap opens it */
    }
  };
  const inApp = !!native();

  const autoTab: RecKind = banPhase ? 'ban' : 'pick';
  useEffect(() => setTab(null), [autoTab]);
  const curTab = tab ?? autoTab;
  const recs = (curTab === 'pick' ? analysis?.pickRecs : curTab === 'ban' ? analysis?.banRecs : analysis?.enemyThreats) ?? [];

  const onRec = (key: string) => {
    const mineOpen = curTab === 'pick' && board.mySeat !== null && !board.ally[board.mySeat];
    const slot = mineOpen ? { kind: 'ally' as const, i: board.mySeat! } : d.nextSlot(curTab === 'pick' ? 'ally' : curTab === 'ban' ? 'bans' : 'enemy');
    if (slot) d.place(key, slot);
  };

  const ours = active ? (active.kind === 'bans' ? active.i < 3 : active.kind === 'ally') : false;
  const sheetTitle = !active
    ? ''
    : active.kind === 'bans'
      ? ours
        ? t('우리 밴 고르기', 'Choose our ban')
        : t('상대 밴 고르기', 'Choose an enemy ban')
      : ours
        ? t('우리 픽 고르기', 'Choose our pick')
        : t('상대 픽 고르기', 'Choose an enemy pick');
  const sheetActions: { label: string; run: () => void }[] = [];
  if (active?.kind === 'ally' && board.mySeat !== active.i)
    sheetActions.push({
      label: t('여기가 내 자리', 'This is my seat'),
      run: () => {
        edit((b) => ({ ...b, mySeat: active.i }));
        setActive(null);
      },
    });
  if (active?.kind === 'ally' && board.mySeat !== active.i)
    for (const f of d.partyOn)
      if ((board.owners ?? [])[active.i] !== f.tag)
        sheetActions.push({
          label: t(`여기는 ${f.name || `#${f.tag}`}`, `This is ${f.name || `#${f.tag}`}`),
          run: () => {
            d.setOwner(active.i, f.tag);
            setActive(null);
          },
        });
  if (active && board[active.kind][active.i])
    sheetActions.push({
      label: t('비우기', 'Clear'),
      run: () => {
        edit((b) => ({ ...b, [active.kind]: b[active.kind].map((x, i) => (i === active.i ? null : x)) }));
        setActive(null);
      },
    });
  const onPick = (key: string) => {
    if (!active) return;
    d.place(key, active);
    // Bans are usually entered one after another, so the sheet moves on by itself.
    const rest = board[active.kind].map((x, i) => (i === active.i ? key : x === key ? null : x));
    const next = active.kind === 'bans' ? rest.indexOf(null) : -1;
    setActive(next >= 0 ? { kind: 'bans', i: next } : null);
  };

  const loadout = (
    <ErrorBoundary>
      <LoadoutPanel map={board.map} mode={board.mode} ally={board.ally} enemy={d.state.enemy} mySeat={board.mySeat} owned={d.owned} onMine={d.play} />
    </ErrorBoundary>
  );

  return (
    <div className="page">
      {d.undo && (
        <p className="undo small">
          {t('새 판을 감지해서 보드를 비웠어요.', 'A new game was seen, so the board was cleared.')}
          <button className="btn small-btn push" onClick={d.takeBack}>
            {t('되돌리기', 'Undo')}
          </button>
          <button className="x" aria-label={t('닫기', 'Close')} onClick={() => d.setUndo(null)}>
            ×
          </button>
        </p>
      )}
      <div className="draft-main">
        <div className="draft-left">
          {analysis?.mapNote ? (
            <ErrorBoundary>
              <MapCard note={analysis.mapNote} auto={!!board.map && board.read.map === board.map} />
            </ErrorBoundary>
          ) : (
            <section className="launch">
              <div>
                <h1 className="map-title">{t('드래프트', 'Draft')}</h1>
                <p className="map-line">
                  {launch.live
                    ? launch.status
                    : launch.start
                      ? t('게임 화면을 공유하면 맵과 밴, 픽이 저절로 채워져요. 아래에서 직접 골라도 돼요.', 'Share the game screen and the map, bans and picks fill in by themselves. You can also choose them below.')
                      : t('맵을 고르고 밴과 픽을 차례로 눌러 주세요.', 'Choose the map, then tap in the bans and picks.')}
                </p>
              </div>
              <Reactor
                label={launch.live ? t('게임 화면을 읽는 중', 'Reading the game screen') : t('드래프트 시작', 'Start a draft')}
                busy={launch.live}
                onClick={launch.live ? undefined : (launch.start ?? startByHand)}
              />
            </section>
          )}
          <Stage board={board} analysis={analysis} wishes={d.wishes} done={d.done} banPhase={banPhase} active={active} onSlot={setActive} ownerOf={d.ownerOf} />
          {d.done && (
            <section className="panel record">
              <span>{t('이번 판은 어땠나요?', 'How did this game go?')}</span>
              <button className="btn small-btn" onClick={() => d.record(true)}>
                {t('승리', 'Won')}
              </button>
              <button className="btn small-btn" onClick={() => d.record(false)}>
                {t('패배', 'Lost')}
              </button>
              {d.recorded && <span className="muted small">{d.recorded}</span>}
            </section>
          )}
          <section className="page">
            <div className="tools">
              <button className="btn small-btn" onClick={() => setActive(d.nextSlot())} disabled={!d.nextSlot()}>
                {t('다음 칸 채우기', 'Fill the next slot')}
              </button>
              <button className="btn small-btn" onClick={() => setManual(!manual)} aria-expanded={manual}>
                {t('맵·순서 바꾸기', 'Change map and order')}
              </button>
              <button className="btn ghost small-btn" onClick={d.reset}>
                {t('비우기', 'Clear')}
              </button>
            </div>
            {(manual || !board.map) && (
              <div className="panel manual">
                <select
                  ref={mapBox}
                  aria-label={t('맵', 'Map')}
                  value={board.map ?? ''}
                  onChange={(e) => {
                    const m = maps.find((x) => x.name === e.target.value);
                    if (m) teachTitle(m.name, m.mode);
                    edit((b) => ({ ...b, map: m?.name ?? null, mode: m?.mode ?? b.mode }));
                    if (m && byHand.current) setActive(d.nextSlot());
                    byHand.current = false;
                  }}
                >
                  <option value="">{t('맵 선택', 'Choose a map')}</option>
                  {Object.keys(modes)
                    .filter((id) => maps.some((m) => m.mode === id))
                    .map((id) => (
                      <optgroup key={id} label={modeName(id)}>
                        {maps
                          .filter((m) => m.mode === id)
                          .map((m) => (
                            <option key={m.name} value={m.name}>
                              {mapName(m.name)}
                              {m.games ? t(` (${m.games.toLocaleString()}판)`, ` (${m.games.toLocaleString()} games)`) : ''}
                            </option>
                          ))}
                      </optgroup>
                    ))}
                  {board.map && !maps.some((m) => m.name === board.map) && <option value={board.map}>{mapName(board.map)}</option>}
                </select>
                <div className="field">
                  <span className="label">{t('첫 픽', 'First pick')}</span>
                  <div className="seg">
                    {(['ally', 'enemy'] as Side[]).map((s) => (
                      <button key={s} className={board.firstPick === s ? 'on' : ''} onClick={() => edit((b) => ({ ...b, firstPick: s }))}>
                        {s === 'ally' ? t('우리 팀', 'Our team') : t('상대 팀', 'Enemy team')}
                      </button>
                    ))}
                  </div>
                </div>
                <div className="field">
                  <span className="label">{t('단계', 'Phase')}</span>
                  <div className="seg">
                    <button className={banPhase ? 'on' : ''} onClick={() => setBoard((b) => ({ ...b, phase: 'ban' }))}>
                      {t('밴', 'Ban')}
                    </button>
                    <button className={!banPhase ? 'on' : ''} onClick={() => setBoard((b) => ({ ...b, phase: 'pick' }))}>
                      {t('픽', 'Pick')}
                    </button>
                  </div>
                </div>
              </div>
            )}
          </section>
        </div>

        <div className={`draft-right${prep ? ' first' : ''}`}>
          {prep && loadout}
          {!d.done && (
            <>
          <div className="tabs">
            {TABS.map(([k, label]) => (
              <button key={k} className={curTab === k ? 'on' : ''} onClick={() => setTab(k)}>
                {label}
              </button>
            ))}
          </div>
          {d.err && <p className="error small">{d.err}</p>}
          {curTab === 'pick' && d.partyOn.length > 0 && <PartyLine d={d} />}
          <ErrorBoundary>
            <RecList kind={curTab} recs={recs} onSelect={onRec} />
          </ErrorBoundary>
          {curTab === 'pick' && analysis && analysis.unowned.length > 0 && (
            <p className="small muted">
              {t(
                `${analysis.unowned.map((u) => `${name(u.brawler)} ${u.score.toFixed(0)}점`).join(', ')}은 미보유라 뺐어요.`,
                `Left out because you do not own them: ${analysis.unowned.map((u) => `${name(u.brawler)} ${t(`${u.score.toFixed(0)}점`, `${u.score.toFixed(0)} pts`)}`).join(', ')}.`,
              )}
            </p>
          )}
            </>
          )}
          {!prep && loadout}
        </div>
      </div>
      {!inApp && <CapturePanel visible={visible} onSnapshot={d.onSnapshot} onScreen={d.setScreen} onTeach={(h) => d.place(h.key, h)} onLaunch={setLaunch} />}

      {active && (
        <BrawlerPicker
          title={sheetTitle}
          taken={d.taken}
          highlight={new Set(recs.slice(0, 5).map((r) => r.brawler))}
          actions={sheetActions}
          onPick={onPick}
          onClose={() => setActive(null)}
        />
      )}
    </div>
  );
}
