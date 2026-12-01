import { useEffect, useState } from 'react';
import type { Side, VisionResult } from '../../../shared/types.ts';
import { BrawlerPicker } from '../components/BrawlerPicker.tsx';
import { CapturePanel } from '../components/CapturePanel.tsx';
import { ErrorBoundary } from '../components/ErrorBoundary.tsx';
import { LoadoutPanel } from '../components/LoadoutPanel.tsx';
import { MapCard } from '../components/MapCard.tsx';
import { type RecKind, RecList } from '../components/RecList.tsx';
import { Stage } from '../components/Stage.tsx';
import { compact } from '../lib/board.ts';
import { native } from '../lib/native.ts';
import { useApp } from '../lib/store.tsx';
import { type Slot, useDraft } from '../lib/useDraft.ts';

const pad = (xs: string[], n: number) => [...xs.slice(0, n), ...Array(Math.max(0, n - xs.length)).fill(null)];
const TABS: [RecKind, string][] = [
  ['pick', '픽'],
  ['ban', '밴'],
  ['threat', '상대 예상'],
];

export function DraftPage({ visionEnabled, visible }: { visionEnabled: boolean; visible: boolean }) {
  const { maps, modes, name } = useApp();
  const d = useDraft();
  const { board, analysis, edit, setBoard, banPhase, prep } = d;
  const [active, setActive] = useState<Slot | null>(null);
  const [tab, setTab] = useState<RecKind | null>(null);
  const [manual, setManual] = useState(false);
  const inApp = !!native();

  const autoTab: RecKind = banPhase ? 'ban' : 'pick';
  useEffect(() => setTab(null), [autoTab]);
  const curTab = tab ?? autoTab;
  const recs = (curTab === 'pick' ? analysis?.pickRecs : curTab === 'ban' ? analysis?.banRecs : analysis?.enemyThreats) ?? [];

  const applyVision = (r: VisionResult) => {
    if (r.screen === 'not_draft' || r.screen === 'result') return;
    setBoard((b) => {
      const n = { ...b };
      if (r.map) {
        const hit = maps.find((m) => m.name.toLowerCase() === r.map!.toLowerCase());
        n.map = hit?.name ?? r.map;
        n.mode = hit?.mode ?? r.mode ?? b.mode;
      } else if (r.mode) n.mode = r.mode;
      if (r.firstPick) n.firstPick = r.firstPick;
      if (r.screen === 'ban_phase') n.phase = 'ban';
      if (r.screen === 'pick_phase') n.phase = 'pick';
      // Only grow lists: a frame that misses a brawler should not erase it.
      if (r.bans.length >= compact(b.bans).length) n.bans = pad(r.bans, 6);
      if (r.ally.length >= compact(b.ally).length) n.ally = pad(r.ally, 3);
      if (r.enemy.length >= compact(b.enemy).length) n.enemy = pad(r.enemy, 3);
      if (r.ally.length + r.enemy.length > 0) n.phase = 'pick';
      return n;
    });
  };

  const onRec = (key: string) => {
    const mineOpen = curTab === 'pick' && board.mySeat !== null && !board.ally[board.mySeat];
    const slot = mineOpen ? { kind: 'ally' as const, i: board.mySeat! } : d.nextSlot(curTab === 'pick' ? 'ally' : curTab === 'ban' ? 'bans' : 'enemy');
    if (slot) d.place(key, slot);
  };

  const sheetTitle = !active ? '' : active.kind === 'bans' ? `${active.i < 3 ? '우리' : '상대'} 밴 고르기` : `${active.kind === 'ally' ? '우리' : '상대'} 픽 고르기`;
  const sheetActions: { label: string; run: () => void }[] = [];
  if (active?.kind === 'ally' && board.mySeat !== active.i)
    sheetActions.push({
      label: '여기가 내 자리',
      run: () => {
        edit((b) => ({ ...b, mySeat: active.i }));
        setActive(null);
      },
    });
  if (active && board[active.kind][active.i])
    sheetActions.push({
      label: '비우기',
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
      <LoadoutPanel map={board.map} mode={board.mode} ally={board.ally} enemy={d.state.enemy} mySeat={board.mySeat} />
    </ErrorBoundary>
  );

  return (
    <div className="page">
      {d.undo && (
        <p className="undo small">
          새 판을 감지해서 보드를 비웠어요.
          <button className="btn small-btn push" onClick={d.takeBack}>
            되돌리기
          </button>
          <button className="x" aria-label="닫기" onClick={() => d.setUndo(null)}>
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
            <section>
              <h1 className="map-title">맵을 골라 주세요</h1>
              <p className="map-line">밴/픽 화면을 읽으면 자동으로 채워져요</p>
            </section>
          )}
          <Stage board={board} analysis={analysis} wishes={d.wishes} done={d.done} banPhase={banPhase} active={active} onSlot={setActive} />
          {d.done && (
            <section className="panel record">
              <span>이번 판은 어땠나요?</span>
              <button className="btn small-btn" onClick={() => d.record(true)}>
                승리
              </button>
              <button className="btn small-btn" onClick={() => d.record(false)}>
                패배
              </button>
              {d.recorded && <span className="muted small">{d.recorded}</span>}
            </section>
          )}
          <section className="page">
            <div className="tools">
              <button className="btn small-btn" onClick={() => setActive(d.nextSlot())} disabled={!d.nextSlot()}>
                다음 칸 채우기
              </button>
              <button className="btn small-btn" onClick={() => setManual(!manual)} aria-expanded={manual}>
                맵·순서 바꾸기
              </button>
              <button className="btn ghost small-btn" onClick={d.reset}>
                비우기
              </button>
            </div>
            {(manual || !board.map) && (
              <div className="panel manual">
                <select
                  aria-label="맵"
                  value={board.map ?? ''}
                  onChange={(e) => {
                    const m = maps.find((x) => x.name === e.target.value);
                    edit((b) => ({ ...b, map: m?.name ?? null, mode: m?.mode ?? b.mode }));
                  }}
                >
                  <option value="">맵 선택</option>
                  {Object.keys(modes)
                    .filter((id) => maps.some((m) => m.mode === id))
                    .map((id) => (
                      <optgroup key={id} label={modes[id].ko}>
                        {maps
                          .filter((m) => m.mode === id)
                          .map((m) => (
                            <option key={m.name} value={m.name}>
                              {m.name}
                              {m.games ? ` (${m.games.toLocaleString()}판)` : ''}
                            </option>
                          ))}
                      </optgroup>
                    ))}
                  {board.map && !maps.some((m) => m.name === board.map) && <option value={board.map}>{board.map}</option>}
                </select>
                <div className="field">
                  <span className="label">첫 픽</span>
                  <div className="seg">
                    {(['ally', 'enemy'] as Side[]).map((s) => (
                      <button key={s} className={board.firstPick === s ? 'on' : ''} onClick={() => edit((b) => ({ ...b, firstPick: s }))}>
                        {s === 'ally' ? '우리 팀' : '상대 팀'}
                      </button>
                    ))}
                  </div>
                </div>
                <div className="field">
                  <span className="label">단계</span>
                  <div className="seg">
                    <button className={banPhase ? 'on' : ''} onClick={() => setBoard((b) => ({ ...b, phase: 'ban' }))}>
                      밴
                    </button>
                    <button className={!banPhase ? 'on' : ''} onClick={() => setBoard((b) => ({ ...b, phase: 'pick' }))}>
                      픽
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
          <ErrorBoundary>
            <RecList kind={curTab} recs={recs} onSelect={onRec} />
          </ErrorBoundary>
          {curTab === 'pick' && analysis && analysis.unowned.length > 0 && (
            <p className="small muted">
              {analysis.unowned.map((u) => `${name(u.brawler)} ${u.score.toFixed(0)}점`).join(', ')}은 미보유라 뺐어요.
            </p>
          )}
            </>
          )}
          {!prep && loadout}
        </div>
      </div>
      {!inApp && <CapturePanel visionEnabled={visionEnabled} visible={visible} onVision={applyVision} onSnapshot={d.onSnapshot} onScreen={d.setScreen} onTeach={(h) => d.place(h.key, h)} />}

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
