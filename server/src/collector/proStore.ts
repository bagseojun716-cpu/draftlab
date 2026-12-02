/** Where the tournament games are kept between runs (next to the match database). */
import fs from 'node:fs';
import path from 'node:path';
import type { ProGame } from '../../../shared/meta/pro.ts';
import { config } from '../config.ts';

export interface ProStore {
  newest: string | null;
  games: ProGame[];
}
export const proPath = () => process.env.PRO_PATH ?? path.join(path.dirname(config.dbPath), 'pro.json');

export function readPro(file = proPath()): ProStore {
  try {
    const x = JSON.parse(fs.readFileSync(file, 'utf8')) as ProStore;
    return Array.isArray(x.games) ? x : { newest: null, games: [] };
  } catch {
    return { newest: null, games: [] };
  }
}
