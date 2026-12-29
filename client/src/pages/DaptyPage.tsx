import { type FormEvent, type ReactNode, useCallback, useEffect, useRef, useState } from 'react';
import { open as openChat, titleOf } from '../../../shared/dapty/chats.ts';
import { plain, replyOf } from '../../../shared/dapty/tools.ts';
import type { Block } from '../../../shared/dapty/types.ts';
import { t } from '../../../shared/i18n.ts';
import { AiSetup } from '../components/AiSetup.tsx';
import { Avatar } from '../components/Avatar.tsx';
import { Stat } from '../components/Charts.tsx';
import { ChatList } from '../components/ChatList.tsx';
import { Core } from '../components/Core.tsx';
import { Prose } from '../components/Prose.tsx';
import { askAi, getAi, troubleOf, useAi } from '../lib/ai.ts';
import { api } from '../lib/api.ts';
import { loadGames } from '../lib/collection.ts';
import { type Chat, chats, copyText, getBook, type Turn, useBook } from '../lib/dapty.ts';
import { useApp } from '../lib/store.tsx';
import { canListen, canSpeak, hush, listen, speak } from '../lib/voice.ts';

/** A question that came along with a link, for the talk that was opened for it. */
interface Brought {
  chat: string;
  q: string;
  typed: boolean;
}

/**
 * Dapty: answers questions about growing the account from the ranked statistics and the player's own collection. What
 * the player types goes to the AI when they have entered a key; the suggested questions are answered by the built-in
 * engine, at once and for free. There can be many talks; each remembers only what was said in it.
 */
export function DaptyPage() {
  const { inventory } = useApp();
  // Another account has its own talks.
  const tag = inventory?.tag ?? '';
  const book = useBook(tag);
  const chat = openChat(book);
  const brought = useRef<Brought | null>(null);
  const [list, setList] = useState(false);
  const [, look] = useState(0);

  // "#dapty?q=…" opens a talk of its own; `me` says the player typed the question.
  useEffect(() => {
    const fromLink = () => {
      const from = new URLSearchParams(location.hash.split('?')[1] ?? '');
      const q = from.get('q')?.slice(0, 300);
      if (!q) return;
      history.replaceState(null, '', '#dapty');
      brought.current = { chat: chats.fresh(tag), q, typed: from.has('me') };
      look((n) => n + 1);
    };
    fromLink();
    window.addEventListener('hashchange', fromLink);
    return () => window.removeEventListener('hashchange', fromLink);
  }, [tag]);

  const fresh = () => {
    chats.fresh(tag);
    setList(false);
  };
  return (
    <div className="dapty-wrap">
      <aside className="panel dapty-side" aria-label={t('대화 목록', 'Chats')}>
        <ChatList tag={tag} book={book} onOpen={() => {}} onNew={fresh} />
      </aside>
      <Talk key={`${tag} ${chat.id}`} tag={tag} chat={chat} brought={brought} onList={() => setList(true)} onNew={fresh} />
      {list && (
        <div className="sheet-back" onMouseDown={(e) => e.target === e.currentTarget && setList(false)} onKeyDown={(e) => e.key === 'Escape' && setList(false)}>
          <section className="sheet" role="dialog" aria-modal="true" aria-label={t('대화 목록', 'Chats')}>
            <header className="sheet-head">
              <div className="sheet-title">
                <span>{t('대화 목록', 'Chats')}</span>
                <button type="button" autoFocus className="x push" aria-label={t('닫기', 'Close')} onClick={() => setList(false)}>
                  ×
                </button>
              </div>
            </header>
            <div className="sheet-body">
              <ChatList tag={tag} book={book} onOpen={() => setList(false)} onNew={fresh} />
            </div>
          </section>
        </div>
      )}
    </div>
  );
}

const Icon = ({ d }: { d: string }) => (
  <svg viewBox="0 0 24 24" aria-hidden>
    <path d={d} />
  </svg>
);
const ICONS = {
  list: 'M4 6.5h16M4 12h16M4 17.5h10',
  add: 'M12 5v14M5 12h14',
  copy: 'M9 9h10v11H9zM15 9V4H5v11h4',
  done: 'M5 12.5l4.5 4.5L19 7.5',
  sound: 'M4 9.5v5h3.5L12 18.5V5.5L7.5 9.5ZM15.5 9a4.2 4.2 0 0 1 0 6M18 6.5a7.8 7.8 0 0 1 0 11',
  quiet: 'M8 8h8v8H8z',
  again: 'M19 12a7 7 0 1 1-2.2-5.1M19 4v4.5h-4.5',
  edit: 'M5 19l1-4L16 5l3 3L9 18ZM14 7l3 3',
  mic: 'M12 4a2.5 2.5 0 0 1 2.5 2.5v5a2.5 2.5 0 0 1-5 0v-5A2.5 2.5 0 0 1 12 4ZM6.5 11.5a5.5 5.5 0 0 0 11 0M12 17v3',
  send: 'M12 19V5M5.5 11.5 12 5l6.5 6.5',
  down: 'M12 5v14M5.5 12.5 12 19l6.5-6.5',
};

/** A small button with a sign; its words are for the screen reader and the tooltip. */
function Tool({ label, d, on, onClick }: { label: string; d: string; on?: boolean; onClick: () => void }) {
  return (
    <button type="button" className={`icon${on ? ' on' : ''}`} aria-label={label} title={label} onClick={onClick}>
      <Icon d={d} />
    </button>
  );
}

function Talk({ tag, chat, brought, onList, onNew }: { tag: string; chat: Chat; brought: { current: Brought | null }; onList: () => void; onNew: () => void }) {
  const { inventory, mains, name, roster } = useApp();
  const id = chat.id;
  /** The question being answered, and the turn it takes the place of when it is asked again. */
  const [asking, setAsking] = useState<{ q: string; from: number } | null>(null);
  const turns = asking ? chat.turns.slice(0, asking.from) : chat.turns;
  const [problem, setProblem] = useState('');
  const [text, setText] = useState('');
  /** The turn whose question is being put in other words. */
  const [editing, setEditing] = useState<number | null>(null);
  const ai = useAi();
  const [setup, setSetup] = useState(false);
  /** The AI at work: what it has written so far, and the seconds its service made it wait. */
  const [live, setLive] = useState<{ text: string; looking?: boolean; wait?: number } | null>(null);
  const [copied, setCopied] = useState<number | null>(null);
  const [aloud, setAloud] = useState<number | null>(null);
  const [mic, setMic] = useState<(() => void) | null>(null);
  const [below, setBelow] = useState(false);
  const stop = useRef<AbortController | null>(null);
  const busy = useRef(false);
  const last = useRef<HTMLDivElement>(null);
  const end = useRef<HTMLDivElement>(null);
  const box = useRef<HTMLTextAreaElement>(null);

  const ask = useCallback(
    async (q: string, typed = false, at?: number) => {
      if (busy.current) return;
      busy.current = true;
      const before = openTurns(tag, id);
      const from = at ?? before.length;
      const past = before.slice(0, from);
      setAsking({ q, from });
      setProblem('');
      setEditing(null);
      const topic = past.at(-1)?.reply.topic ?? null;
      const record = loadGames(tag);
      // The old answer makes way only once the new one is here. An answer on its way when the page is left still comes in.
      const add = (reply: Turn['reply']) => {
        if (at !== undefined) chats.cut(tag, id, from);
        chats.add(tag, id, { q, reply, ...(typed && { typed }) });
      };
      const builtIn = () => api.dapty({ q: q.slice(0, 300), topic, inventory, mains, record });
      try {
        if (!typed || !getAi().on) return add(await builtIn());
        let written = '';
        stop.current = new AbortController();
        setLive({ text: '' });
        try {
          add(
            await askAi({
              q, topic, turns: past, inventory, mains, record, roster, name,
              signal: stop.current.signal,
              onText: (x) => {
                written = x;
                setLive({ text: x });
              },
              onLook: () => setLive({ text: '', looking: true }),
              onWait: (wait) => setLive({ text: '', wait }),
            }),
          );
        } catch (e) {
          const why = troubleOf(e);
          if (why.stopped) {
            // What was written before the stop stays; with nothing written yet, the question goes back into the box.
            if (written) add(replyOf(written, { q, topic, roster }));
            else if (at === undefined) setText(q);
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
    [inventory, mains, tag, id, roster, name],
  );

  // The question a link brought, or Dapty's opening words in an empty talk.
  const waiting = brought.current?.chat === id ? brought.current : null;
  // Coming from another page the opening words may already be on their way: the question then waits for them.
  const greeted = useRef(false);
  useEffect(() => {
    if (!roster.length || busy.current) return;
    if (waiting) {
      brought.current = null;
      void ask(waiting.q, waiting.typed, 0);
    } else if (!greeted.current && !openTurns(tag, id).length) {
      greeted.current = true;
      void ask('');
    }
  }, [roster.length, ask, waiting, tag, id, brought, asking]);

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
    if (count + (asking ? 1 : 0) < 2) {
      if (back) window.scrollTo(0, 0);
      return;
    }
    if (!back) {
      go(calm() ? 'auto' : 'smooth');
      return;
    }
    // Back on this tab: the app puts every page at its top first, so the jump comes right after that.
    const timer = setTimeout(() => go('auto'));
    return () => clearTimeout(timer);
  }, [count, asking]);

  // The way down to the newest words, while they are out of sight.
  useEffect(() => {
    if (!end.current) return;
    const eye = new IntersectionObserver(([e]) => setBelow(!e.isIntersecting && e.boundingClientRect.top > 0));
    eye.observe(end.current);
    return () => eye.disconnect();
  }, []);
  useEffect(() => () => void hush(), []);

  const send = (e?: FormEvent) => {
    e?.preventDefault();
    const q = text.trim();
    if (!q || busy.current) return;
    mic?.();
    setText('');
    void ask(q, true, editing ?? undefined);
  };
  const about = (k: string) => void ask(t(`${name(k)} 어때?`, `How is ${name(k)}?`));
  const copy = async (i: number) => {
    if (!(await copyText(plain(turns[i].reply.blocks, name).replace(/\*\*/g, '')))) return setProblem(t('복사하지 못했어요', 'Could not copy'));
    setCopied(i);
    setTimeout(() => setCopied((x) => (x === i ? null : x)), 1600);
  };
  const read = (i: number) => {
    if (aloud === i) {
      hush();
      return setAloud(null);
    }
    setAloud(i);
    speak(plain(turns[i].reply.blocks, name), () => setAloud((x) => (x === i ? null : x)));
  };
  const hear = () => {
    if (mic) return mic();
    const had = text.trim();
    setProblem('');
    const quit = listen({
      text: (s) => setText(`${had}${had ? ' ' : ''}${s}`),
      end: (error) => {
        setMic(null);
        if (error) setProblem(t('마이크를 쓸 수 없어요. 브라우저에서 마이크를 허용해 주세요.', 'The microphone is not available. Allow it in the browser.'));
        box.current?.focus();
      },
    });
    setMic(() => quit);
  };
  const next = turns.findLast((x) => x.reply.next.length)?.reply.next ?? [];
  const begun = turns.some((x) => x.q);

  return (
    <div className="page dapty">
      <header className="dapty-head">
        <Core size={64} busy={asking !== null} />
        <div>
          <h1>{t('댑티', 'Dapty')}</h1>
          <p className="muted small">{titleOf(chat) || t('계정 성장 도우미', 'Helps your account grow')}</p>
        </div>
        <span className="dapty-tools">
          {!ai.on && (
            <button type="button" className="btn small-btn" onClick={() => setSetup(true)}>
              {t('AI 켜기', 'Turn AI on')}
            </button>
          )}
          <span className="dapty-new">
            <Tool label={t('새 대화', 'New chat')} d={ICONS.add} onClick={onNew} />
          </span>
          <span className="dapty-list">
            <Tool label={t('대화 목록', 'Chats')} d={ICONS.list} onClick={onList} />
          </span>
        </span>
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
          <div key={i} className={`dapty-turn${editing !== null && i >= editing ? ' old' : ''}`} ref={i === count - 1 && asking === null ? last : undefined}>
            {x.q && (
              <div className="dapty-mine">
                <Tool
                  label={t('질문 고치기', 'Edit the question')}
                  d={ICONS.edit}
                  onClick={() => {
                    if (busy.current) return;
                    setEditing(i);
                    setText(x.q);
                    box.current?.focus();
                  }}
                />
                <p className="dapty-me">{x.q}</p>
              </div>
            )}
            <div className="dapty-reply">
              {x.reply.blocks.map((b, j) => (
                <BlockView key={j} b={b} about={about} />
              ))}
            </div>
            {x.q && (
              <div className="dapty-acts">
                <Tool label={copied === i ? t('복사했어요', 'Copied') : t('답변 복사', 'Copy the answer')} d={copied === i ? ICONS.done : ICONS.copy} on={copied === i} onClick={() => void copy(i)} />
                {canSpeak && <Tool label={aloud === i ? t('그만 읽기', 'Stop reading') : t('소리 내어 읽기', 'Read aloud')} d={aloud === i ? ICONS.quiet : ICONS.sound} on={aloud === i} onClick={() => read(i)} />}
                {ai.on && i === count - 1 && asking === null && <Tool label={t('AI로 다시 답하기', 'Answer again with AI')} d={ICONS.again} onClick={() => void ask(x.q, true, i)} />}
              </div>
            )}
          </div>
        ))}
        {asking && (
          <div className="dapty-turn" ref={last}>
            {asking.q && <p className="dapty-me">{asking.q}</p>}
            {live?.text ? (
              <div className="dapty-reply writing">
                <Prose text={live.text} />
              </div>
            ) : (
              <p className="dapty-think">
                <span className="spin" aria-hidden />
                {live?.wait ? t(`무료 한도 때문에 ${live.wait}초쯤 기다렸다가 답할게요`, `The free limit makes me wait about ${live.wait} seconds`) : live && !live.looking ? t('생각하고 있어요', 'Thinking') : t('찾아보고 있어요', 'Looking it up')}
              </p>
            )}
          </div>
        )}
        <div ref={end} />
      </div>

      <div className="dapty-bottom">
        {below && (
          <button type="button" className="icon dapty-down" aria-label={t('맨 아래로', 'To the newest')} onClick={() => end.current?.scrollIntoView({ block: 'end', behavior: calm() ? 'auto' : 'smooth' })}>
            <Icon d={ICONS.down} />
          </button>
        )}
        {problem && <p className="error small">{problem}</p>}
        {editing !== null ? (
          <p className="undo small">
            {t('보내면 이 질문부터 다시 이어져요.', 'Sending it restarts the chat from this question.')}
            <button
              type="button"
              className="btn small-btn push"
              onClick={() => {
                setEditing(null);
                setText('');
              }}
            >
              {t('취소', 'Cancel')}
            </button>
          </p>
        ) : (
          asking === null &&
          next.length > 0 && (
            <div className={begun ? 'chips' : 'starters'}>
              {next.map((q) => (
                <button key={q} type="button" className="chip" onClick={() => void ask(q)}>
                  {q}
                </button>
              ))}
            </div>
          )
        )}
        <form className="dapty-ask" onSubmit={send}>
          <textarea
            ref={box}
            rows={1}
            value={text}
            onChange={(e) => setText(e.target.value)}
            onKeyDown={(e) => {
              // Enter sends, with Shift it starts a new line. While a syllable is still being put together it does neither.
              if (e.key !== 'Enter' || e.shiftKey || e.nativeEvent.isComposing) return;
              e.preventDefault();
              send();
            }}
            maxLength={ai.on ? 1000 : 300}
            enterKeyHint="send"
            autoComplete="off"
            aria-label={t('댑티에게 물어보기', 'Ask Dapty')}
            placeholder={mic ? t('듣고 있어요', 'Listening') : t('댑티에게 물어보기', 'Ask Dapty')}
          />
          {canListen && !live && (
            <button type="button" className={`mic${mic ? ' on' : ''}`} aria-pressed={!!mic} onClick={hear} aria-label={t('말로 물어보기', 'Ask by voice')} title={t('말로 물어보기', 'Ask by voice')}>
              <Icon d={ICONS.mic} />
            </button>
          )}
          {/* Pressing it must not take the focus from the box: the keyboard would close under the finger. */}
          {live ? (
            <button key="stop" type="button" onPointerDown={(e) => e.preventDefault()} onClick={() => stop.current?.abort()} aria-label={t('그만', 'Stop')}>
              <Icon d={ICONS.quiet} />
            </button>
          ) : (
            <button key="send" type="submit" className="holo" disabled={!text.trim() || asking !== null} onPointerDown={(e) => e.preventDefault()} aria-label={t('보내기', 'Send')}>
              <Icon d={ICONS.send} />
            </button>
          )}
        </form>
        {ai.on && <p className="dapty-fine">{t('AI가 답해요. 틀릴 수 있어요.', 'AI answers, and can be wrong')}</p>}
      </div>
    </div>
  );
}

const calm = () => matchMedia('(prefers-reduced-motion: reduce)').matches;
/** The turns as they are stored now, not as they were when the page was last drawn. */
const openTurns = (tag: string, id: string): Turn[] => getBook(tag).chats.find((c) => c.id === id)?.turns ?? [];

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
