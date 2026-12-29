/**
 * The totals this project's own web page publishes (data/meta.json), for the PC app: a PC collects only while it is on, the
 * page's data grows around the clock. Only totals come in, nothing goes out; the last file is kept for days without internet.
 */
import fs from 'node:fs';
import path from 'node:path';
import { type Bundle, isBundle } from '../../../shared/engine/bundle.ts';
import { config, ROOT } from '../config.ts';

const FILE = path.join(path.dirname(config.dbPath), 'published.json');
const EVERY = 2 * 3600_000;
const TOO_OLD = 7 * 86400_000;
let kept: Bundle | null | undefined;

/** The page of the repository this copy came from, unless DATA_URL names another file. */
function address(): string | null {
  if (process.env.DATA_URL) return process.env.DATA_URL;
  try {
    const m = /url\s*=\s*\S*github\.com[:/]([\w.-]+)\/([\w.-]+?)(?:\.git)?\s/.exec(fs.readFileSync(path.join(ROOT, '.git', 'config'), 'utf8'));
    return m && `https://${m[1]}.github.io/${m[2]}/data/meta.json`;
  } catch {
    return null;
  }
}

const parse = (text: string): Bundle | null => {
  const x: unknown = JSON.parse(text);
  return isBundle(x) ? x : null;
};

export function published(): Bundle | null {
  if (kept === undefined) {
    try {
      kept = parse(fs.readFileSync(FILE, 'utf8'));
    } catch {
      kept = null;
    }
  }
  return kept && Date.now() - kept.made < TOO_OLD ? kept : null;
}

export function startPublished(onNew: () => void) {
  const url = address();
  if (!url) return;
  const look = async () => {
    try {
      const r = await fetch(url, { signal: AbortSignal.timeout(30_000) });
      if (!r.ok) throw new Error(String(r.status));
      const text = await r.text();
      const got = parse(text);
      if (!got || got.made <= (published()?.made ?? 0)) return;
      fs.writeFileSync(FILE, text);
      kept = got;
      onNew();
    } catch (e) {
      console.warn('[published]', e instanceof Error ? e.message : e);
    }
  };
  void look();
  setInterval(look, EVERY).unref();
}
