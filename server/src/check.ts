/**
 * `npm run check` — verifies the API key in .env without starting the app.
 * Never prints key values.
 */
import { config } from './config.ts';
import { bsApi, BsApiError } from './collector/bsApi.ts';

const ok = (s: string) => console.log(`  ✔ ${s}`);
const bad = (s: string) => console.log(`  ✖ ${s}`);
const info = (s: string) => console.log(`    ${s}`);

async function publicIp(): Promise<string> {
  try {
    const r = await fetch('https://api.ipify.org', { signal: AbortSignal.timeout(5000) });
    return (await r.text()).trim();
  } catch {
    return '(확인 실패)';
  }
}

let failures = 0;

console.log('\n공식 Brawl Stars API (메타 수집)');
if (!config.bsToken) {
  bad('BRAWLSTARS_API_TOKEN 이 비어 있습니다.');
  failures++;
} else {
  try {
    const { items } = await bsApi.brawlers();
    ok(`연결 성공 — 브롤러 ${items.length}명`);
    const top = await bsApi.topPlayers('KR', 3);
    ok(`랭킹 조회 성공 — 한국 1위 ${top.items[0]?.name ?? '-'}`);
    const log = await bsApi.battlelog(top.items[0].tag);
    const types = [...new Set(log.items.map((i) => i.battle.type ?? '?'))].join(', ');
    ok(`배틀로그 조회 성공 — 최근 ${log.items.length}판, 종류: ${types}`);
  } catch (e) {
    failures++;
    if (e instanceof BsApiError) {
      bad(`실패 (${e.status} ${e.reason}): ${e.message}`);
      if (e.reason === 'accessDenied.invalidIp' || e.status === 403) {
        info(`이 PC의 공인 IP: ${await publicIp()}`);
        info('developer.brawlstars.com 에서 이 IP를 허용 IP로 넣은 키를 새로 만들어 주세요.');
      }
    } else bad(`실패: ${e instanceof Error ? e.message : e}`);
  }
}

console.log(failures ? `\n${failures}개 항목 실패\n` : '\n모두 정상입니다. 서버를 켜면 수집이 동작합니다.\n');
process.exit(failures ? 1 : 0);
