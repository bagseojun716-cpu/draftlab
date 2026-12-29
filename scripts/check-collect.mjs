/**
 * Is DraftLab still collecting matches?  node scripts/check-collect.mjs [--fix]
 * Looks at the runs on GitHub and at the published data itself: a run is marked as passed even when its collecting
 * step failed, so the runs alone do not tell. With --fix a stopped collection is started again.
 * Used by .github/workflows/watch.yml every hour, and by hand. Needs the GitHub command line tool, signed in.
 * Ends with 0 when all is well, 1 when something is wrong, 2 when it could not look.
 */
import { execFileSync } from 'node:child_process';
import fs from 'node:fs';

const FLOW = 'pages.yml';
/** Runs start every two hours and take about 25 minutes. */
const LATE_HOURS = 3;
const OLD_HOURS = 5;
/** Fewer new matches than this in each of the last three runs means something is wrong again (it was 7,000 in December). */
const LOW = 15_000;

const gh = (...a) => execFileSync('gh', a, { encoding: 'utf8', maxBuffer: 1 << 28, stdio: ['ignore', 'pipe', 'ignore'] });
/** Reading is tried three times: one hiccup on GitHub's side is no news. */
const read = (...a) => {
  for (let i = 0; ; i++) {
    try {
      return gh(...a);
    } catch (e) {
      if (i === 2) throw e;
      Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, 3000);
    }
  }
};
process.on('uncaughtException', (e) => {
  console.error(`확인하지 못했어요: ${e.message.split('\n')[0]}`);
  process.exit(2);
});
const hours = (t) => (Date.now() - new Date(t).getTime()) / 3600_000;
const say = (h) => (h < 1 ? `${Math.max(1, Math.round(h * 60))}분 전` : `${h.toFixed(1)}시간 전`);

const repo = process.env.GITHUB_REPOSITORY || JSON.parse(read('repo', 'view', '--json', 'nameWithOwner')).nameWithOwner;
const [owner, name] = repo.split('/');

const runs = JSON.parse(read('run', 'list', '--repo', repo, '--workflow', FLOW, '--limit', '30', '--json', 'databaseId,event,status,conclusion,createdAt'))
  // A push only rebuilds the page. A run that another one replaced in the queue never started.
  .filter((r) => r.event !== 'push' && r.conclusion !== 'cancelled');
const active = runs.find((r) => r.status !== 'completed');
const done = runs.filter((r) => r.status === 'completed');
const good = done.find((r) => r.conclusion === 'success');
let failed = 0;
while (failed < done.length && done[failed].conclusion !== 'success') failed++;

/** New matches of the latest finished runs, from their logs. */
const added = done.filter((r) => r.conclusion === 'success').slice(0, 3).map((r) => {
  try {
    const m = gh('run', 'view', String(r.databaseId), '--repo', repo, '--log').match(/\[collect\] 새 경기 ([\d,]+)/);
    return m ? Number(m[1].replaceAll(',', '')) : 0;
  } catch {
    return null; // the log is gone or not readable: not a reason for an alarm
  }
});

let data = null;
for (let i = 0; i < 3 && !data; i++) {
  try {
    const r = await fetch(`https://${owner}.github.io/${name}/data/meta.json`, { cache: 'no-store', signal: AbortSignal.timeout(20_000) });
    if (r.ok) data = await r.json();
  } catch {
    /* tried again, then reported below */
  }
}

const late = !good || hours(good.createdAt) > LATE_HOURS;
const old = !data?.newest || hours(data.newest) > OLD_HOURS;
const known = added.filter((n) => n !== null);
const low = known.length === 3 && known.every((n) => n < LOW);
const stuck = active && hours(active.createdAt) > 1.5;

const problems = [];
if (late) problems.push(good ? `마지막으로 성공한 수집이 ${say(hours(good.createdAt))}이에요.` : '최근에 성공한 수집이 없어요.');
if (failed >= 2) problems.push(`수집이 ${failed}번 연속 실패했어요.`);
if (!data) problems.push('공개된 자료 파일을 읽을 수 없어요.');
else if (old) problems.push(`가장 최근 경기가 ${say(hours(data.newest))} 것이에요. 작업은 돌아도 새 경기가 안 들어오고 있어요.`);
if (known[0] === 0) problems.push('마지막 수집에서 새 경기를 하나도 못 모았어요.');
if (low) problems.push(`최근 3번 모두 새 경기가 ${LOW.toLocaleString()}판보다 적어요.`);
if (stuck) problems.push(`지금 도는 수집이 ${say(hours(active.createdAt))}에 시작해서 아직 안 끝났어요.`);

let action = '';
if (process.argv.includes('--fix') && !active && (late || old || known[0] === 0)) {
  gh('workflow', 'run', FLOW, '--repo', repo, '--ref', 'main');
  action = '멈춘 수집을 다시 시작했어요.';
}

const lines = [
  problems.length ? '수집에 문제가 있어요.' : '수집이 잘 되고 있어요.',
  ...problems.map((p) => `- ${p}`),
  ...(action ? [action] : []),
  '',
  `최근 수집의 새 경기: ${known.map((n) => `${n.toLocaleString()}판`).join(', ') || '알 수 없음'} (새것부터)`,
  `공개된 자료: ${data ? `${data.matches.toLocaleString()}판, 가장 최근 경기 ${data.newest ? say(hours(data.newest)) : '없음'}` : '읽지 못함'}`,
  `지금: ${active ? `수집 중 (${say(hours(active.createdAt))} 시작)` : '다음 차례를 기다리는 중'}`,
];
console.log(lines.join('\n'));
if (process.env.REPORT_FILE) fs.writeFileSync(process.env.REPORT_FILE, lines.join('\n'));
process.exitCode = problems.length ? 1 : 0;
