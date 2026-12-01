import type { Side } from './types.ts';

/** Ranked pick order: first-pick team 1, other team 2, first team 2, other team 1. */
export function pickOrder(first: Side): Side[] {
  const other: Side = first === 'ally' ? 'enemy' : 'ally';
  return [first, other, other, first, first, other];
}

/** Whose turn it is, given how many picks each side has locked. */
export function turnInfo(firstPick: Side, allyCount: number, enemyCount: number) {
  const order = pickOrder(firstPick);
  let a = 0;
  let e = 0;
  for (let i = 0; i < order.length; i++) {
    const s = order[i];
    if (s === 'ally' && a < allyCount) a++;
    else if (s === 'enemy' && e < enemyCount) e++;
    else {
      let n = 0;
      for (let j = i; j < order.length && order[j] === s; j++) n++;
      return { turn: s as Side | null, pickIndex: i as number | null, picksThisTurn: n };
    }
  }
  return { turn: null as Side | null, pickIndex: null as number | null, picksThisTurn: 0 };
}

/** Pick number (1..6) of each slot: [ally slot numbers, enemy slot numbers]. */
export function slotNumbers(firstPick: Side): { ally: number[]; enemy: number[] } {
  const ally: number[] = [];
  const enemy: number[] = [];
  pickOrder(firstPick).forEach((s, i) => (s === 'ally' ? ally : enemy).push(i + 1));
  return { ally, enemy };
}

/** Infers the first-pick side from how many picks each team has (1-2-2-1 order). */
export function inferFirstPick(ally: number, enemy: number): Side | null {
  const allyFirst = ['0,0', '1,0', '1,1', '1,2', '2,2', '3,2', '3,3'];
  const enemyFirst = ['0,0', '0,1', '1,1', '2,1', '2,2', '2,3', '3,3'];
  const k = `${ally},${enemy}`;
  const a = allyFirst.includes(k);
  const e = enemyFirst.includes(k);
  return a && !e ? 'ally' : e && !a ? 'enemy' : null;
}
