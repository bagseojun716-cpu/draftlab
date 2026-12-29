/**
 * Reads a question typed by a player, in Korean or English: which brawlers, map, mode and role it names, how many
 * coins and power points, and what it wants to know. Plain rules, so it works offline, costs nothing and answers the
 * same question the same way.
 */
import { gameName } from '../i18n.ts';
import type { Brawler, Role } from '../types.ts';
import type { Intent, Part, Topic, Understood } from './types.ts';

// ---------- brawler names ----------
/** Names people type besides the official ones. */
const ALIASES: Record<string, string[]> = {
  'EL PRIMO': ['프리모'],
  DYNAMIKE: ['다이너', '다이나마이크'],
  MORTIS: ['모티'],
  EMZ: ['에메즈', '엠지'],
  SQUEAK: ['스퀵'],
  'LARRY & LAWRIE': ['래리앤로리', '래리', 'larry', 'lawrie'],
  'R-T': ['알티', 'rt'],
  '8-BIT': ['에잇비트', '팔비트', '8bit'],
  'MR. P': ['미스터피', 'mr p', 'mrp'],
  'THUNDER FROGS': ['선더프로그스', '썬더프로그'],
  EDGAR: ['에드가'],
  SHELLY: ['셸리', '쉐리'],
  SHADE: ['쉐이드'],
  ASH: ['애시'],
  AMBER: ['엠버'],
  JANET: ['재닛'],
  DAMIAN: ['데미앙'],
  RUFFS: ['colonel ruffs', '러프스대령'],
};
const BATCHIM = ['은', '이', '을', '과', '이랑', '으로', '이나', '이면', '인데', '이는'];
const OPEN = ['는', '가', '를', '와', '랑', '로', '나', '면', '네'];
const ANY = ['도', '만', '의', '한테', '보다', '부터', '까지', '에', '에게', '처럼', '말고', '대신', '같은', '하고'];
/** Words that may stand right behind a name without a space ("콜트카운터"). */
const AFTER = /^(카운터|상성|천적|약점|세팅|셋팅|빌드|만렙|렙|레벨|키우|키울|키워|육성|분석|어때|어떄|어떰|추천|하이퍼|기어|가젯|스파|스타|버피|맵|비용|얼마|전적|기록|승률|조합|시너지|궁합|좋|쎄|센|강|구려|사도|살까|vs|대)/;
/** Verbs and endings that look like a short name ("트로피 올리는 법", "해 보는 중"). */
const NOT_A_NAME: Record<string, RegExp> = {
  올리: /^(는\s*(법|방법|데|거|게|건|중|것)|면|게|나)/,
  보: /^(는\s*(눈|법|거|중|맵|게|데)|면|나|네)/,
  지기: /^(만|는\s*(하|싫)|도)/,
  지지: /^(도|만|는\s*않|를\s*않)/,
  보니: /^(까|\s*(좋|별로))/,
  모: /^(로|의)/,
  진: /^(도|이|의)\s*(안|나가)/,
  칼: /^(로|같)/,
  비: /^(로|의)/,
};

const isHangul = (c: string | undefined) => !!c && c >= '가' && c <= '힣';
const hasBatchim = (word: string) => {
  const c = word.charCodeAt(word.length - 1) - 0xac00;
  return c >= 0 && c < 11172 && c % 28 !== 0;
};

/** May `name`, found in the text with `before` and `after` around it, be a brawler here? */
function standsAlone(name: string, before: string, after: string): boolean {
  if (NOT_A_NAME[name]?.test(after)) return false;
  // "왜 자꾸 지지" is a complaint, not Gigi.
  if (name === '지지' && /(왜|자꾸|계속|맨날|또)\s*$/.test(before)) return false;
  const prev = before.at(-1);
  // "내콜트" is fine; "플레이어" must not become Rey, "레벨" not Belle.
  if (isHangul(prev) && !/(^|[^가-힣])(내|제|우리|그럼|이제|랑|와|과|하고|대|보다)$/.test(before) && name.length < 4) return false;
  if (!isHangul(after[0])) return true;
  if (AFTER.test(after)) return true;
  if (name.length >= 3) return true;
  const word = /^[가-힣]+/.exec(after)?.[0] ?? '';
  return [...(hasBatchim(name) ? BATCHIM : OPEN), ...ANY].includes(word);
}

const JAMO = (s: string) =>
  [...s]
    .flatMap((ch) => {
      const c = ch.charCodeAt(0) - 0xac00;
      return c >= 0 && c < 11172 ? [`c${Math.floor(c / 588)}`, `v${Math.floor((c % 588) / 28)}`, ...(c % 28 ? [`f${c % 28}`] : [])] : [ch];
    });
function distance(a: string[], b: string[], max: number): number {
  if (Math.abs(a.length - b.length) > max) return max + 1;
  let row = b.map((_, j) => j + 1);
  row.unshift(0);
  for (let i = 1; i <= a.length; i++) {
    const next = [i];
    for (let j = 1; j <= b.length; j++) next.push(Math.min(row[j] + 1, next[j - 1] + 1, row[j - 1] + (a[i - 1] === b[j - 1] ? 0 : 1)));
    row = next;
  }
  return row[b.length];
}

const esc = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
const GAP = '\u0001';

interface Found {
  at: number;
  key: string;
}
function findBrawlers(text: string, roster: Brawler[]): { keys: string[]; rest: string } {
  const names: [string, string][] = roster.flatMap((b) => [b.ko.toLowerCase(), b.name.toLowerCase(), b.key.toLowerCase(), ...(ALIASES[b.key] ?? [])].map((n): [string, string] => [n, b.key]));
  // Longest first: "비비" before "비", "엘 프리모" before "프리모".
  const uniq = [...new Map(names.map((x) => [x[0], x])).values()].sort((a, b) => b[0].length - a[0].length);
  const found: Found[] = [];
  let rest = text;
  for (const [name, key] of uniq) {
    const korean = /[가-힣]/.test(name);
    const letters = [...name.replace(/[\s.&-]/g, '')];
    const re = new RegExp(korean ? letters.map(esc).join('[\\s.&-]*') : `(?<![a-z0-9])${letters.map(esc).join("[\\s.&'-]*")}(?:'s)?(?![a-z0-9])`, 'g');
    rest = rest.replace(re, (m: string, ...args: unknown[]) => {
      const at = args.find((x): x is number => typeof x === 'number')!;
      const before = rest.slice(0, at);
      const after = rest.slice(at + m.length);
      if (korean ? !standsAlone(name, before, after) : key === 'MAX' && (/^\s*(level|out|power|next|a\b|my|it|brawler|first|someone|which)/.test(after) || /(to|should i|can i|i|fully|who|which|what|the)\s*$/.test(before))) return m;
      found.push({ at, key });
      // Same length, so the places of later finds still order them as they were typed.
      return GAP.repeat(m.length);
    });
  }
  // A misspelt longer name: one or two letters off ("콜래트", "모티즈").
  if (!found.length) {
    const long = uniq.filter(([n]) => /^[가-힣\s]{3,}$/.test(n)).map(([n, key]) => ({ jamo: JAMO(n.replace(/\s/g, '')), key }));
    for (const m of text.matchAll(/[가-힣]{3,}/g)) {
      const bare = m[0].replace(/(은|는|이|가|을|를|도|만|랑|이랑|한테|부터)$/, '');
      const best = [m[0], bare]
        .filter((w) => w.length >= 3)
        .flatMap((w) => long.map(({ jamo, key }) => ({ key, d: distance(JAMO(w), jamo, 2), size: jamo.length })))
        .filter((x) => x.d <= (x.size >= 9 ? 2 : 1))
        .sort((a, b) => a.d - b.d)[0];
      if (best) {
        found.push({ at: m.index, key: best.key });
        rest = rest.slice(0, m.index) + GAP.repeat(m[0].length) + rest.slice(m.index + m[0].length);
      }
    }
  }
  return { keys: [...new Set(found.sort((a, b) => a.at - b.at).map((f) => f.key))], rest };
}

// ---------- maps, modes, roles ----------
/** English map names as Korean players write them by sound; official Korean names are added as the app learns them. */
const MAP_SOUND: Record<string, string[]> = {
  'Hard Rock Mine': ['하드 락 마인', '하드록 마인'],
  'Crystal Arcade': ['크리스탈 아케이드'],
  'Double Swoosh': ['더블 스우시', '더블 스워시'],
  Undermine: ['언더마인'],
  'Gem Fort': ['젬 포트'],
  'Center Stage': ['센터 스테이지'],
  'Pinball Dreams': ['핀볼 드림'],
  'Triple Dribble': ['트리플 드리블'],
  'Sneaky Fields': ['스니키 필드', '스네이키 필드'],
  'Safe Zone': ['세이프 존'],
  'Hot Potato': ['핫 포테이토'],
  'Kaboom Canyon': ['카붐 캐니언'],
  'Bridge Too Far': ['브릿지 투 파', '브리지 투 파'],
  'Shooting Star': ['슈팅 스타'],
  Hideout: ['하이드아웃'],
  'Layer Cake': ['레이어 케이크'],
  'Dry Season': ['드라이 시즌'],
  'Dueling Beetles': ['듀얼링 비틀'],
  'Open Business': ['오픈 비즈니스'],
  'Parallel Plays': ['패러렐 플레이'],
  'Ring of Fire': ['링 오브 파이어'],
  "Belle's Rock": ['벨즈 락', '벨스 락'],
  'Flaring Phoenix': ['플레어링 피닉스'],
  'Out in the Open': ['아웃 인 디 오픈'],
  'New Horizons': ['뉴 호라이즌'],
};
const MODE_WORDS: [string, RegExp][] = [
  ['gemGrab', /(젬|잼)\s*그랩|보석\s*(모드|전)?|gem\s*grab/],
  ['brawlBall', /브롤\s*볼|축구|brawl\s*ball/],
  ['heist', /하이스트|금고|heist/],
  ['bounty', /바운티|bounty/],
  ['hotZone', /핫\s*존|hot\s*zone/],
  ['knockout', /(녹|넉)\s*아웃|knock\s*out/],
];
const ROLE_WORDS: [Role, RegExp][] = [
  ['tank', /탱커|탱크|탱(?![가-힣])|\btanks?\b/],
  ['assassin', /암살자?|어쌔신|\bassassins?\b/],
  ['marksman', /저격수?|스나|\b(marksm[ae]n|snipers?)\b/],
  ['thrower', /투척|던지는|\bthrowers?\b/],
  ['support', /서포터|서폿|힐러|\b(supports?|healers?)\b/],
  ['controller', /컨트롤러|\bcontrollers?\b/],
  ['damage', /딜러|\bdamage dealers?\b/],
];
const loose = (s: string) => new RegExp([...s.toLowerCase().replace(/[\s'’.]/g, '')].map(esc).join("[\\s'’.]*"));

// ---------- coins and power points ----------
const COIN = '(?:코인|골드|coins?|gold)';
const PP = '(?:파워\\s*포인트|파포|파워\\s*포|power\\s*points?|pp)';
const NUM = '((?:\\d[\\d,]*(?:\\.\\d+)?\\s*(?:만|천|백|k)?(?:\\s*\\d[\\d,]*\\s*(?:천|백)?)?)|(?:만|천))';
/** "1만 2천" → 12000, "5천" → 5000, "12k" → 12000 */
export function readNumber(s: string): number {
  const unit: Record<string, number> = { 만: 10000, 천: 1000, 백: 100, k: 1000 };
  let sum = 0;
  for (const m of s.toLowerCase().matchAll(/(\d[\d,]*(?:\.\d+)?)?\s*(만|천|백|k)?/g)) {
    if (!m[1] && !m[2]) continue;
    sum += (m[1] ? Number(m[1].replace(/,/g, '')) : 1) * (m[2] ? unit[m[2]] : 1);
  }
  return Math.round(sum);
}
function readMoney(text: string): { coins: number | null; pp: number | null } {
  const word = new RegExp(`${COIN}|${PP}`).exec(text);
  const digit = /\d|만|천/.exec(text);
  if (!word || !digit) return { coins: null, pp: null };
  // "코인 5000 파포 2000" or "5000코인 2000파포": whichever comes first says how the pairs are written. A word left
  // without a number that way takes the one on its other side ("5000코인 파포 2000"), unless that is spoken for.
  const wordFirst = word.index < digit.index;
  const taken = new Set<number>();
  const get = (w: string, after: boolean) => {
    const m = new RegExp(after ? `${w}\\s*(?:이|은|는|가|을|를|도|만)?\\s*${NUM}` : `${NUM}\\s*(?:개|의)?\\s*${w}`, 'd').exec(text);
    const at = m?.indices?.[1][0];
    if (!m || at === undefined || taken.has(at)) return null;
    taken.add(at);
    return readNumber(m[1]);
  };
  const first = { coins: get(COIN, wordFirst), pp: get(PP, wordFirst) };
  return { coins: first.coins ?? get(COIN, !wordFirst), pp: first.pp ?? get(PP, !wordFirst) };
}

// ---------- what is wanted ----------
const WANT = {
  help: /뭐\s*(할|하는)|할\s*수\s*있|도와|도움말|사용법|누구(야|니|세요|임)|넌\s*뭐|너\s*뭐|이름이|자기소개|\bhelp\b|what can you|who are you/,
  hello: /^[\s!.~]*(안녕|하이|ㅎㅇ|헬로|반가|hi|hello|hey|yo)(?![a-z])/,
  thanks: /고마|감사|땡큐|ㄱㅅ|ㄳ|thank|thx/,
  counter: /카운터|상성|천적|약점|약한|약해|이기는|잡는|못\s*이|counter|weak|beats?\b|against/,
  synergy: /시너지|조합|같이|함께|궁합|팀원|어울리|synerg|team\s*mates?|pairs?\b|\bwith\b/,
  gear: /기어|\bgears?\b/,
  gadget: /가젯|\bgadgets?\b/,
  sp: /스타\s*파워|스파(?![가-힣])|star\s*powers?/,
  hyper: /하이퍼|하차(?![가-힣])|hyper/,
  buffie: /버피|buff(ie|y)/,
  build: /세팅|셋팅|빌드|\b(build|loadout)\b/,
  where: /맵|어디|어느\s*(판|곳)|\b(maps?|where)\b/,
  cost: /비용|얼마|가격|몇\s*코인|드는|드나|들어\?|\b(cost|price|how much|how many)\b/,
  record: /전적|기록|최근|성적|내\s*승률|(잘|못)\s*(하는|쓰는)|왜\s*(자꾸|계속|이렇게)?\s*(지|져|졌|못)|\bmy (record|stats|win|results)|recent|losing|lately/,
  trophies: /트로피|프레스티지|troph(y|ies)|prestige/,
  condition: /조건|자격|필요|몇\s*명|입장|들어가|가려면|가고|열리|열려|갈\s*수|require|need|unlock|reach|enter/,
  ranked: /경쟁전|랭크|다이아|신화|전설|마스터|(?<![가-힣])프로(?![가-힣])|\b(ranked|diamond|mythic|legendary|masters)\b/,
  account: /계정|분석|진단|상태|평가|부족|문제|점검|내\s*브롤러|\b(account|analy[sz]e|review|diagnos|missing)/,
  earn: /모으|모아|벌(어|려|기|지)|얻|수급|파밍|\b(earn|farm|get more)\b/,
  resource: /코인|골드|파워\s*포인트|파포|재화|coins?|gold|power\s*points?/,
  unlock: /새\s*브롤러|신규|신캐|뽑|해금|언락|안\s*가진|없는\s*브롤러|미보유|\b(new brawler|don'?t (have|own)|not own)/,
  grow: /만렙|11\s*렙|파워\s*11|레벨|렙|업글|업그레이드|키우|키울|키워|육성|올릴|올려|올리|투자|먼저|다음|성장|upgrade|level|\bmax\b|invest|\bnext\b|grow/,
  pick: /뭐|추천|좋은|좋아|좋|강한|강해|쎈|센|쎄|세\?|티어|메타|누구|누가|픽|best|pick|strong|tier|meta|good|play|who|which|what/,
} as const;
/** "그럼", "걔", "it": the question goes on about the brawler of the last answer. */
const SAME = /^(그럼|그러면|근데|그리고|then|and)|걔|얘(?!기)|(그|이)\s*(브롤러|캐릭)|그거|\b(it|its|him|her|that|them|this brawler)\b/;

export function understand(q: string, roster: Brawler[], maps: string[], topic?: Topic | null): Understood {
  const said = q.toLowerCase().normalize('NFC');
  const aboutDapty = /댑티(가|는|란|이란)?\s*(뭐|누구|무엇)|\b(who|what) is dapty\b/.test(said);
  let text = ` ${said.replace(/댑티(야|아)?(?![가-힣])|\bdapty\b/g, ' ').trim()} `;
  const cut = (re: RegExp) => {
    const m = re.exec(text);
    if (m) text = text.slice(0, m.index) + GAP.repeat(m[0].length) + text.slice(m.index + m[0].length);
    return !!m;
  };
  const map = [...maps].sort((a, b) => b.length - a.length).find((m) => [m, gameName(m), ...(MAP_SOUND[m] ?? [])].some((n) => cut(loose(n)))) ?? null;
  const mode = MODE_WORDS.find(([, re]) => cut(re))?.[0] ?? null;
  const { keys, rest } = findBrawlers(text, roster);
  text = rest;
  const role = ROLE_WORDS.find(([, re]) => re.test(text))?.[0] ?? null;
  const { coins, pp } = readMoney(text);
  const has = (k: keyof typeof WANT) => WANT[k].test(text);
  const part: Part | null = (['hyper', 'buffie', 'gear', 'gadget', 'sp'] as const).find((p) => has(p)) ?? null;

  let brawlers = keys;
  const oneBrawler = (): Intent | null => {
    if (has('counter')) return 'counter';
    if (has('synergy')) return 'synergy';
    if (part || has('build')) return 'loadout';
    if (has('cost') || coins !== null || pp !== null) return 'cost';
    if (has('where')) return 'maps';
    return null;
  };
  const intent = ((): Intent => {
    if (aboutDapty) return 'help';
    if (brawlers.length >= 2) return has('counter') || /이기|이겨|\bwin\b/.test(text) ? 'versus' : has('synergy') ? 'versus' : 'compare';
    if (brawlers.length === 1) return oneBrawler() ?? (has('record') ? 'record' : 'brawler');
    // Nothing named, but the talk was about a brawler: "그럼 카운터는?", "세팅은?"
    if (topic?.brawler && !map && !mode && !role) {
      const short = q.replace(/[\s?!.~]/g, '').length <= 7;
      const go = oneBrawler();
      if (SAME.test(text.trim()) || (short && go && !(part && /부터|누구|먼저|뭐|first|who|which/.test(text)))) {
        brawlers = [topic.brawler];
        if (go) return go;
        if (has('grow') || has('pick') || has('account')) return 'brawler';
        brawlers = [];
      }
    }
    if (coins !== null || pp !== null) return 'budget';
    if (has('earn') && has('resource')) return 'earn';
    if (has('unlock') && !part) return 'unlock';
    if (role && has('grow') && !map && !mode) return 'next';
    if (map || mode || role) return has('record') ? 'record' : 'pick';
    if (part) return 'parts';
    if (has('ranked') && (has('condition') || /티어|등급|\b(rank up|climb)\b/.test(text))) return 'ranked';
    if (has('record')) return 'record';
    if (has('trophies')) return 'trophies';
    if (has('cost')) return 'costs';
    if (has('account')) return 'account';
    if (has('grow')) return 'next';
    if (has('help')) return 'help';
    if (has('hello')) return 'hello';
    if (has('thanks')) return 'thanks';
    if (has('resource')) return 'budget';
    if (has('ranked')) return 'ranked';
    if (has('pick') && /브롤러|픽|메타|티어|강|좋|센|쎈|쎄|추천|best|strong|meta|tier|pick|brawler/.test(text)) return 'pick';
    return 'unknown';
  })();
  return { intent, brawlers, map, mode, role, part, coins, pp };
}
