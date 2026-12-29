import { type FormEvent, useMemo, useState } from 'react';
import { asText, type Book, type Chat, listed, search, titleOf } from '../../../shared/dapty/chats.ts';
import { plain } from '../../../shared/dapty/tools.ts';
import { t } from '../../../shared/i18n.ts';
import { ago } from '../App.tsx';
import { chats, copyText } from '../lib/dapty.ts';
import { useApp } from '../lib/store.tsx';

/** From this many talks on there is a box to search them. */
const MANY = 5;

/** All talks with Dapty: open one, look for one, pin, rename, copy or delete it. */
export function ChatList({ tag, book, onOpen, onNew }: { tag: string; book: Book; onOpen: () => void; onNew: () => void }) {
  const { name } = useApp();
  const [q, setQ] = useState('');
  const [more, setMore] = useState<string | null>(null);
  const [naming, setNaming] = useState<string | null>(null);
  const [title, setTitle] = useState('');
  const [said, setSaid] = useState<{ text: string; undo?: () => void } | null>(null);
  const [sure, setSure] = useState(false);
  const text = useMemo(() => (r: Chat['turns'][number]['reply']) => plain(r.blocks, name), [name]);
  const all = listed(book.chats);
  const shown = search(all, q, text);
  const save = (e: FormEvent, id: string) => {
    e.preventDefault();
    chats.rename(tag, id, title);
    setNaming(null);
    setMore(null);
  };
  return (
    <div className="chats">
      <button type="button" className="btn primary" onClick={onNew}>
        <svg viewBox="0 0 24 24" aria-hidden>
          <path d="M12 5v14M5 12h14" />
        </svg>
        {t('새 대화', 'New chat')}
      </button>
      {all.length >= MANY && <input className="search" type="search" value={q} onChange={(e) => setQ(e.target.value)} placeholder={t('대화 찾기', 'Search chats')} aria-label={t('대화 찾기', 'Search chats')} />}
      {said && (
        <p className="undo small" role="status">
          {said.text}
          {said.undo && (
            <button
              type="button"
              className="btn small-btn push"
              onClick={() => {
                said.undo!();
                setSaid(null);
              }}
            >
              {t('되돌리기', 'Undo')}
            </button>
          )}
        </p>
      )}
      <ul>
        {shown.map((c) => (
          <li key={c.id} className={c.id === book.now ? 'on' : ''}>
            {naming === c.id ? (
              <form onSubmit={(e) => save(e, c.id)}>
                <input autoFocus value={title} maxLength={60} onChange={(e) => setTitle(e.target.value)} onKeyDown={(e) => e.key === 'Escape' && setNaming(null)} aria-label={t('대화 이름', 'Name of the chat')} />
                <button type="submit" className="btn small-btn">
                  {t('저장', 'Save')}
                </button>
              </form>
            ) : (
              <>
                <button
                  type="button"
                  className="chat-open"
                  aria-current={c.id === book.now || undefined}
                  onClick={() => {
                    chats.show(tag, c.id);
                    onOpen();
                  }}
                >
                  <b>{titleOf(c)}</b>
                  <span>
                    {c.pin && <i>{t('고정됨', 'Pinned')}</i>}
                    {ago(c.at)}
                  </span>
                </button>
                <button type="button" className="icon" aria-expanded={more === c.id} aria-label={t(`${titleOf(c)} 더 보기`, `More for ${titleOf(c)}`)} onClick={() => setMore(more === c.id ? null : c.id)}>
                  <svg viewBox="0 0 24 24" aria-hidden>
                    <path d="M5.5 12h.01M12 12h.01M18.5 12h.01" strokeWidth="3.4" />
                  </svg>
                </button>
              </>
            )}
            {more === c.id && naming !== c.id && (
              <div className="chat-more">
                <button type="button" onClick={() => chats.pin(tag, c.id)}>
                  {c.pin ? t('고정 풀기', 'Unpin') : t('고정', 'Pin')}
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setTitle(titleOf(c));
                    setNaming(c.id);
                  }}
                >
                  {t('이름 바꾸기', 'Rename')}
                </button>
                <button
                  type="button"
                  onClick={async () => {
                    const done = await copyText(asText(c, t('나', 'Me'), t('댑티', 'Dapty'), text));
                    setSaid({ text: done ? t('대화 전체를 복사했어요', 'The whole chat is copied') : t('복사하지 못했어요', 'Could not copy') });
                  }}
                >
                  {t('전체 복사', 'Copy all')}
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setMore(null);
                    setSaid({ text: t('대화를 지웠어요', 'Chat deleted'), undo: chats.drop(tag, c.id) });
                  }}
                >
                  {t('삭제', 'Delete')}
                </button>
              </div>
            )}
          </li>
        ))}
      </ul>
      {!shown.length && <p className="muted small">{all.length ? t('찾는 대화가 없어요.', 'No chat matches.') : t('아직 나눈 대화가 없어요.', 'No chats yet.')}</p>}
      {all.length > 1 && !q && (
        <button
          type="button"
          className="chat-all small"
          onBlur={() => setSure(false)}
          onClick={() => {
            if (!sure) return setSure(true);
            chats.dropAll(tag);
            setSure(false);
            setSaid(null);
          }}
        >
          {sure ? t('한 번 더 누르면 모두 지워져요', 'Press again to delete them all') : t('대화 모두 지우기', 'Delete all chats')}
        </button>
      )}
      <p className="muted small">{t('대화는 이 기기에만 저장돼요.', 'Chats are kept on this device only.')}</p>
    </div>
  );
}
