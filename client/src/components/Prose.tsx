import type { ReactNode } from 'react';

/** The AI's words: paragraphs, lists and bold. Everything else stays the plain text it is; nothing becomes HTML. */
export function Prose({ text }: { text: string }) {
  const out: ReactNode[] = [];
  let items: string[] = [];
  let numbered = false;
  const flush = () => {
    if (!items.length) return;
    const List = numbered ? 'ol' : 'ul';
    out.push(
      <List key={out.length}>
        {items.map((x, i) => (
          <li key={i}>{bold(x)}</li>
        ))}
      </List>,
    );
    items = [];
  };
  for (const line of text.split('\n')) {
    const m = /^\s*(?:[-*•]|(\d+)[.)])\s+(.*)$/.exec(line);
    if (m) {
      if (items.length && numbered !== !!m[1]) flush();
      numbered = !!m[1];
      items.push(m[2]);
      continue;
    }
    flush();
    const s = line.replace(/^#{1,4}\s+/, '').trim();
    if (s) out.push(<p key={out.length}>{bold(s)}</p>);
  }
  flush();
  return <div className="dapty-prose">{out}</div>;
}

const bold = (s: string): ReactNode[] => s.split(/\*\*(.+?)\*\*/g).map((x, i) => (i % 2 ? <b key={i}>{x}</b> : x.replace(/\*\*/g, '')));
