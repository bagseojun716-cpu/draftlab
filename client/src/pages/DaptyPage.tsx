import { type FormEvent, useCallback, useEffect, useRef, useState } from 'react';
import { replyOf } from '../../../shared/dapty/tools.ts';
import type { Block } from '../../../shared/dapty/types.ts';
import { t } from '../../../shared/i18n.ts';
import { Avatar } from '../components/Avatar.tsx';
import { Stat } from '../components/Charts.tsx';
import { AiSetup } from '../components/AiSetup.tsx';
import { Core } from '../components/Core.tsx';
import { Prose } from '../components/Prose.tsx';
import { askAi, getAi, troubleOf, useAi } from '../lib/ai.ts';
import { api } from '../lib/api.ts';
import { loadGames } from '../lib/collection.ts';
import { forgetTalk, loadTalk, saveTalk, type Turn } from '../lib/dapty.ts';
import { useApp } from '../lib/store.tsx';

/** Told when an answer came in after its page was left, so the page now open shows it too. */
const LATE = 'draftlab:talk';

/**
 * Dapty: answers questions about growing the account from the ranked statistics and the player's own collection. What
 * the player types goes to the AI when they have entered a key; the suggested questions are answered by the built-in
 * engine, at once and for free.
 */
export function DaptyPage() {
  const { inventory } = useApp();
  // Another account has its own talk.
  return <Talk key={inventory?.tag ?? ''} />;
}

function Talk() {
  const { inventory, mains, name, roster } = useApp();
  const tag = inventory?.tag ?? '';
  const [turns, setTurns] = useState<Turn[]>(() => loadTalk(tag));
  const [asking, setAsking] = useState<string | null>(null);
  const [problem, setProblem] = useState('');
  const [text, setText] = useState('');
  const ai = useAi();
  const [setup, setSetup] = useState(false);
  /** The AI at work: what it has written so far, and the seconds its service made it wait. */
  const [live, setLive] = useState<{ text: string; looking?: boolean; wait?: number } | null>(null);
  const stop = useRef<AbortController | null>(null);
  const open = useRef(true);
  const busy = useRef(false);
  const talk = useRef(turns);
  const last = useRef<HTMLDivElement>(null);

  const ask = useCallback(
    async (q: string, typed = false) => {
      if (busy.current) return;
      busy.current = true;
      setAsking(q);
      setProblem('');
      const topic = talk.current.at(-1)?.reply.topic ?? null;
      const record = loadGames(tag);
      const add = (reply: Turn['reply']) => {
        talk.current = [...(open.current ? talk.current : loadTalk(tag)), { q, reply }];
        saveTalk(tag, talk.current);
        setTurns(talk.current);
        if (!open.current) window.dispatchEvent(new Event(LATE));
      };
      const builtIn = () => api.dapty({ q: q.slice(0, 300), topic, inventory, mains, record });
      try {
        if (!typed || !getAi().on) return add(await builtIn());
        let text = '';
        stop.current = new AbortController();
        setLive({ text });
        try {
          add(
            await askAi({
              q, topic, turns: talk.current, inventory, mains, record, roster, name,
              signal: stop.current.signal,
              onText: (x) => {
                text = x;
                setLive({ text });
              },
              onLook: () => setLive({ text: '', looking: true }),
              onWait: (wait) => setLive({ text: '', wait }),
            }),
          );
        } catch (e) {
          const why = troubleOf(e);
          if (why.stopped) {
            // What was written before the stop stays; with nothing written yet, the question goes back into the box.
            if (text) add(replyOf(text, { q, topic, roster }));
            else setText(q);
            return;
          }
          add(await builtIn());
          setProblem(t(`${why.text} 이번에는 기본 답변을 보여 드렸어요.`, `${why.text} This answer is from the built-in one.`));
        }
      } catch (e) {
        setProblem((e as Error).message);
        // The question goes back into the box, ready to be sent again.
        if (q) setText(q);
      } finally {
        busy.current = false;
        stop.current = null;
        setLive(null);
        setAsking(null);
      }
    },
    [inventory, mains, tag, roster, name],
  );

  // An answer on its way is paid for: leaving the page lets it finish, and it is there on the way back.
  useEffect(() => {
    open.current = true;
    const late = () => {
      talk.current = loadTalk(tag);
      setTurns(talk.current);
    };
    window.addEventListener(LATE, late);
    return () => {
      open.current = false;
      window.removeEventListener(LATE, late);
    };
  }, [tag]);

  // Opening words the first time, and a question that came along with the link ("#dapty?q=…"); `me` says the player typed it.
  useEffect(() => {
    if (!roster.length) return;
    const fromLink = () => {
      const from = new URLSearchParams(location.hash.split('?')[1] ?? '');
      const q = from.get('q')?.slice(0, 300);
      if (!q) return false;
      history.replaceState(null, '', '#dapty');
      void ask(q, from.has('me'));
      return true;
    };
    if (!fromLink() && !talk.current.length) void ask('');
    window.addEventListener('hashchange', fromLink);
    return () => window.removeEventListener('hashchange', fromLink);
  }, [roster.length, ask]);

  // The newest question goes to the top of the screen, so a long answer is read from its start.
  const count = turns.length;
  const shown = useRef(false);
  useEffect(() => {
    // Newer browsers hand back a promise here, which React would take for the effect's clean-up: nothing is returned.
    const go = (behavior: ScrollBehavior) => {
      last.current?.scrollIntoView({ block: 'start', behavior });
    };
    const back = !shown.current;
    shown.current = true;
    if (count + (asking ? 1 : 0) < 2) return;
    if (!back) {
      go(matchMedia('(prefers-reduced-motion: reduce)').matches ? 'auto' : 'smooth');
      return;
    }
    // Back on this tab: the app puts every page at its top first, so the jump comes right after that.
    const id = setTimeout(() => go('auto'));
    return () => clearTimeout(id);
  }, [count, asking]);

  const send = (e: FormEvent) => {
    e.preventDefault();
    const q = text.trim();
    if (!q || busy.current) return;
    setText('');
    void ask(q, true);
  };
  const clear = () => {
    forgetTalk(tag);
    talk.current = [];
    setTurns([]);
    void ask('');
  };
  const about = (k: string) => void ask(t(`${name(k)} 어때?`, `How is ${name(k)}?`));

  return (
    <div className="page dapty">
      <header className="dapty-head">
        <Core size={76} busy={asking !== null} />
        <div>
          <h1>{t('댑티', 'Dapty')}</h1>
          <p className="muted small">{ai.on ? t('AI가 답해요. 틀릴 수 있어요.', 'AI answers, and can be wrong') : t('계정 성장 도우미', 'Helps your account grow')}</p>
        </div>
        {!ai.on && (
          <button type="button" className="btn small-btn push" onClick={() => setSetup(true)}>
            {t('AI 켜기', 'Turn AI on')}
          </button>
        )}
        {turns.some((x) => x.q) && (
          <button type="button" className={`btn small-btn sign${ai.on ? ' push' : ''}`} disabled={asking !== null} onClick={clear} aria-label={t('대화 지우기', 'Clear chat')} title={t('대화 지우기', 'Clear chat')}>
            <svg viewBox="0 0 24 24" aria-hidden="true">
              <path fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" d="M4.5 7h15M9.5 7V4.5h5V7M6.5 7l1 12.5h9l1-12.5M10.5 11v5M13.5 11v5" />
            </svg>
          </button>
        )}
      </header>

      {setup && (
        <div className="sheet-back" onMouseDown={(e) => e.target === e.currentTarget && setSetup(false)}>
          <section className="sheet" role="dialog" aria-modal="true" aria-label={t('댑티 AI 대화', 'Dapty AI chat')}>
            <header className="sheet-head">
              <div className="sheet-title">
                <span>{t('댑티 AI 대화', 'Dapty AI chat')}</span>
                <button type="button" className="x push" aria-label={t('닫기', 'Close')} onClick={() => setSetup(false)}>
                  ×
                </button>
              </div>
            </header>
            <div className="sheet-body">
              <AiSetup inChat onReady={() => setSetup(false)} />
            </div>
          </section>
        </div>
      )}

      <div className="dapty-log" role="log" aria-live="polite" aria-busy={asking !== null}>
        {turns.map((x, i) => (
          <div key={i} className="dapty-turn" ref={i === count - 1 && asking === null ? last : undefined}>
            {x.q && <p className="dapty-me">{x.q}</p>}
            <div className="dapty-reply">
              {x.reply.blocks.map((b, j) => (
                <BlockView key={j} b={b} about={about} />
              ))}
            </div>
          </div>
        ))}
        {asking !== null && (
          <div className="dapty-turn" ref={last}>
            {asking && <p className="dapty-me">{asking}</p>}
            {live?.text ? (
              <div className="dapty-reply">
                <Prose text={live.text} />
              </div>
            ) : (
              <p className="muted">
                {live?.wait ? t(`무료 한도 때문에 ${live.wait}초쯤 기다렸다가 답할게요`, `The free limit makes me wait about ${live.wait} seconds`) : live && !live.looking ? t('생각하고 있어요', 'Thinking') : t('찾아보고 있어요', 'Looking it up')}
              </p>
            )}
          </div>
        )}
      </div>

      <div className="dapty-bottom">
        {problem && <p className="error small">{problem}</p>}
        {asking === null && turns.length > 0 && (
          <div className="chips">
            {(turns.findLast((x) => x.reply.next.length)?.reply.next ?? []).map((q) => (
              <button key={q} type="button" className="chip" onClick={() => void ask(q)}>
                {q}
              </button>
            ))}
          </div>
        )}
        <form className="dapty-ask" onSubmit={send}>
          <input
            value={text}
            onChange={(e) => setText(e.target.value)}
            maxLength={ai.on ? 1000 : 300}
            enterKeyHint="send"
            autoComplete="off"
            aria-label={t('댑티에게 물어보기', 'Ask Dapty')}
            placeholder={t('댑티에게 물어보기', 'Ask Dapty')}
          />
          {/* Pressing it must not take the focus from the box: the keyboard would close under the finger. */}
          {live ? (
            <button key="stop" type="button" onPointerDown={(e) => e.preventDefault()} onClick={() => stop.current?.abort()} aria-label={t('그만', 'Stop')}>
              <svg viewBox="0 0 24 24" aria-hidden>
                <rect x="7" y="7" width="10" height="10" rx="2" fill="currentColor" />
              </svg>
            </button>
          ) : (
            <button key="send" type="submit" className="holo" disabled={!text.trim() || asking !== null} onPointerDown={(e) => e.preventDefault()} aria-label={t('보내기', 'Send')}>
              <svg viewBox="0 0 24 24" aria-hidden>
                <path fill="none" stroke="currentColor" strokeWidth="2.4" strokeLinecap="round" strokeLinejoin="round" d="M12 19V5M5.5 11.5 12 5l6.5 6.5" />
              </svg>
            </button>
          )}
        </form>
      </div>
    </div>
  );
}

function BlockView({ b, about }: { b: Block; about: (k: string) => void }) {
  const { name } = useApp();
  if (b.kind === 'lead') return <p className="dapty-lead">{b.text}</p>;
  if (b.kind === 'text') return <p className="dapty-text">{b.text}</p>;
  if (b.kind === 'prose') return <Prose text={b.text} />;
  if (b.kind === 'faces')
    return (
      <div className="dapty-faces">
        {b.brawlers.map((k) => (
          <button key={k} type="button" onClick={() => about(k)}>
            <Avatar k={k} size={32} />
            {name(k)}
          </button>
        ))}
      </div>
    );
  if (b.kind === 'link')
    return (
      <a className="btn primary" href={b.href}>
        {b.label}
      </a>
    );
  if (b.kind === 'stats')
    return (
      <div className="stats">
        {b.items.map((s) => (
          <Stat key={s.label} {...s} />
        ))}
      </div>
    );
  if (b.kind === 'costs')
    return (
      <div className="dapty-costs">
        <table>
          <thead>
            <tr>
              <th>{t('항목', 'Item')}</th>
              <th>{t('코인', 'Coins')}</th>
              <th>{t('파워 포인트', 'Power points')}</th>
            </tr>
          </thead>
          <tbody>
            {b.rows.map((r) => (
              <tr key={r.label}>
                <th>{r.label}</th>
                <td>{r.coins ? r.coins.toLocaleString() : '-'}</td>
                <td>{r.pp ? r.pp.toLocaleString() : '-'}</td>
              </tr>
            ))}
          </tbody>
          <tfoot>
            <tr>
              <th>{b.total.label}</th>
              <td>{b.total.coins.toLocaleString()}</td>
              <td>{b.total.pp ? b.total.pp.toLocaleString() : '-'}</td>
            </tr>
          </tfoot>
        </table>
        {b.note && <p className="muted small">{b.note}</p>}
      </div>
    );
  return (
    <div className="dapty-rows">
      {b.head && <h3>{b.head}</h3>}
      <ol>
        {b.rows.map((r) => (
          <li key={`${r.brawler} ${r.title ?? ''}`}>
            <button type="button" onClick={() => about(r.brawler)}>
              <Avatar k={r.brawler} size={44} />
              <span className="up-text">
                <b>
                  {name(r.brawler)}
                  {r.title && <span className="dapty-title">{r.title}</span>}
                </b>
                {r.lines.map((x) => (
                  <span key={x} className="up-figs">
                    {x}
                  </span>
                ))}
              </span>
              {r.value && <span className="dapty-value">{r.value}</span>}
            </button>
          </li>
        ))}
      </ol>
    </div>
  );
}
