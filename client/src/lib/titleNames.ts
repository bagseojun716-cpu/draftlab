/** Gets the names for reading the title of the draft screen, whatever language the game is set to. */
import { TITLE_LANGS, titleLangs } from '../../../shared/meta/titles.ts';
import { api } from './api.ts';
import { prepareMapNames } from './mapTitle.ts';

type Maps = { name: string; mode: string | null }[];

/** Ready with what is known; the names in the phone's own languages follow by themselves. */
export async function prepareTitles(maps: Maps): Promise<void> {
  await prepareMapNames(maps, await api.titleNames([]).catch(() => []));
  const langs = titleLangs(navigator.languages ?? []);
  if (langs.length) void more(maps, langs);
}

const more = (maps: Maps, langs: string[]) =>
  api
    .titleNames(langs)
    .then((names) => prepareMapNames(maps, names))
    .catch(() => {});

let asked = false;
/**
 * The title cannot be read: the game may be set to another language than the phone, so all of them are fetched, once.
 * Each is used as soon as it is there, for the draft is running.
 */
export async function titleUnread(maps: Maps): Promise<void> {
  if (asked) return;
  asked = true;
  for (const lang of TITLE_LANGS) {
    const t = Date.now();
    await more(maps, [lang]);
    // One page at a time from the same site; what was already here costs nothing.
    if (Date.now() - t > 60) await new Promise((r) => setTimeout(r, 500));
  }
}
