/**
 * `npm run check` — verifies the two API keys in .env without starting the app.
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

console.log('\n[1] 공식 Brawl Stars API (메타 수집)');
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

console.log('\n[2] Claude 화면 인식');
if (!process.env.ANTHROPIC_API_KEY && !process.env.ANTHROPIC_AUTH_TOKEN) {
  bad('ANTHROPIC_API_KEY 가 비어 있습니다.');
  failures++;
} else {
  try {
    const { analyzeScreenshot } = await import('./vision/analyze.ts');
    // Any non-draft image works for a smoke test: a brawler portrait should come back as "not_draft".
    const img = await fetch('https://cdn.brawlify.com/brawlers/borderless/16000000.png', { signal: AbortSignal.timeout(10_000) });
    const b64 = Buffer.from(await img.arrayBuffer()).toString('base64');
    const r = await analyzeScreenshot(`data:image/png;base64,${b64}`);
    ok(`호출 성공 — 모델 ${r.model}, ${(r.ms / 1000).toFixed(1)}초, 판독 결과 "${r.screen}"`);
    if (r.screen !== 'not_draft') info('(테스트 이미지는 드래프트 화면이 아니므로 not_draft 가 정상입니다)');
  } catch (e) {
    failures++;
    bad(`실패: ${e instanceof Error ? e.message : e}`);
  }
}

console.log(failures ? `\n${failures}개 항목 실패\n` : '\n모두 정상입니다. 서버를 켜면 수집과 화면 인식이 동작합니다.\n');
process.exit(failures ? 1 : 0);
