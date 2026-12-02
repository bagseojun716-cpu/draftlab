/**
 * Reads the phone's screen directly over adb, so no screen sharing is needed.
 * Only the newest frame is kept, in memory, and nothing is written to disk. Capturing stops by
 * itself when no page has asked for a frame for a while.
 */
import { t } from '../../../shared/i18n.ts';
import { spawn } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';

const IDLE_STOP_MS = 15_000;
const CAPTURE_TIMEOUT_MS = 8_000;
const MIN_GAP_MS = 600;
const MAX_FRAME = 24 * 1024 * 1024;

export function findAdb(): string | null {
  const env = process.env.ADB_PATH?.trim();
  if (env) return env;
  const exe = process.platform === 'win32' ? 'adb.exe' : 'adb';
  for (const dir of (process.env.PATH ?? '').split(path.delimiter)) if (dir && fs.existsSync(path.join(dir, exe))) return path.join(dir, exe);
  // winget's scrcpy package ships adb; its folder may not be on this process's PATH yet.
  const pkgs = path.join(process.env.LOCALAPPDATA ?? '', 'Microsoft', 'WinGet', 'Packages');
  try {
    for (const p of fs.readdirSync(pkgs).filter((x) => x.startsWith('Genymobile.scrcpy_')))
      for (const v of fs.readdirSync(path.join(pkgs, p)).filter((x) => x.startsWith('scrcpy-win64'))) {
        const f = path.join(pkgs, p, v, exe);
        if (fs.existsSync(f)) return f;
      }
  } catch {
    /* not installed */
  }
  return null;
}

/** Runs adb and returns its stdout. ADB_PATH may point at a .mjs/.cjs stub (used by the tests). */
export function adb(args: string[], timeout = 6000): Promise<Buffer> {
  const bin = findAdb();
  if (!bin) return Promise.reject(new Error(t('adb를 찾지 못했습니다 (scrcpy 설치 필요).', 'adb was not found (scrcpy must be installed).')));
  const stub = /\.[mc]?js$/.test(bin);
  return new Promise((resolve, reject) => {
    const p = spawn(stub ? process.execPath : bin, stub ? [bin, ...args] : args, { windowsHide: true });
    const out: Buffer[] = [];
    let size = 0;
    let err = '';
    const timer = setTimeout(() => {
      p.kill();
      reject(new Error(t('휴대폰이 응답하지 않습니다.', 'The phone does not answer.')));
    }, timeout);
    p.stdout.on('data', (d: Buffer) => {
      size += d.length;
      if (size > MAX_FRAME) p.kill();
      else out.push(d);
    });
    p.stderr.on('data', (d: Buffer) => (err = (err + d.toString()).slice(-400)));
    p.on('error', (e) => {
      clearTimeout(timer);
      reject(e);
    });
    p.on('close', (code) => {
      clearTimeout(timer);
      if (code === 0) resolve(Buffer.concat(out));
      else reject(new Error(err.trim() || t(`adb 종료 코드 ${code}`, `adb exit code ${code}`)));
    });
  });
}

export const isPng = (b: Buffer) => b.length > 1000 && b.readUInt32BE(0) === 0x89504e47;
export const isJpeg = (b: Buffer) => b.length > 1000 && b[0] === 0xff && b[1] === 0xd8;

/** Connects to a phone that was paired before, if one is advertised on the Wi-Fi and none is connected. */
export async function ensureDevice(): Promise<string> {
  const list = async () =>
    (await adb(['devices'])).toString().split(/\r?\n/).flatMap((l) => {
      const m = /^(\S+)\t(\w+)/.exec(l);
      return m ? [{ serial: m[1], state: m[2] }] : [];
    });
  let devs = await list();
  if (!devs.some((d) => d.state === 'device')) {
    const found = (await adb(['mdns', 'services']).catch(() => Buffer.alloc(0))).toString();
    for (const m of found.matchAll(/^(\S+)\s+_adb-tls-connect/gm)) await adb(['connect', `${m[1]}._adb-tls-connect._tcp`], 8000).catch(() => {});
    devs = await list();
  }
  const ready = devs.find((d) => d.state === 'device');
  if (ready) return ready.serial;
  if (devs.some((d) => d.state === 'unauthorized')) throw new Error(t('휴대폰에서 디버깅 허용을 눌러 주세요.', 'Please allow debugging on the phone.'));
  throw new Error(t('휴대폰이 보이지 않습니다. 무선 디버깅이 켜져 있고 같은 Wi-Fi인지 확인하세요.', 'The phone cannot be seen. Check that wireless debugging is on and it is on the same Wi-Fi.'));
}

const st = {
  running: false,
  serial: null as string | null,
  format: 'png' as 'png' | 'jpeg',
  frame: null as Buffer | null,
  seq: 0,
  at: 0,
  ms: 0,
  error: null as string | null,
  lastAsk: 0,
  reconnects: 0,
};

let generation = 0;
async function loop(id: number) {
  const alive = () => st.running && id === generation;
  while (alive()) {
    const t0 = Date.now();
    if (t0 - st.lastAsk > IDLE_STOP_MS) {
      stopPhone();
      break;
    }
    try {
      if (!st.serial) {
        st.serial = await ensureDevice();
        // Newer Android can send JPEG, which is much smaller over Wi-Fi.
        const help = await adb(['-s', st.serial, 'shell', 'screencap', '-h']).catch((e: Error) => Buffer.from(e.message));
        st.format = /-j\b/.test(help.toString()) ? 'jpeg' : 'png';
      }
      const buf = await adb(['-s', st.serial, 'exec-out', 'screencap', st.format === 'jpeg' ? '-j' : '-p'], CAPTURE_TIMEOUT_MS);
      if (st.format === 'jpeg' && !isJpeg(buf)) {
        st.format = 'png';
        continue;
      }
      if (st.format === 'png' && !isPng(buf)) throw new Error(t('휴대폰 화면을 읽지 못했습니다.', 'Could not read the phone screen.'));
      if (!alive()) break;
      st.frame = buf;
      st.seq++;
      st.at = Date.now();
      st.ms = st.at - t0;
      st.error = null;
    } catch (e) {
      if (!alive()) break;
      st.error = (e as Error).message.slice(0, 160);
      if (st.serial) st.reconnects++;
      st.serial = null;
      st.frame = null;
      await new Promise((r) => setTimeout(r, 2000));
    }
    const left = MIN_GAP_MS - (Date.now() - t0);
    if (left > 0) await new Promise((r) => setTimeout(r, left));
  }
}

export function startPhone() {
  st.lastAsk = Date.now();
  if (st.running) return;
  Object.assign(st, { running: true, serial: null, frame: null, error: null, reconnects: 0 });
  void loop(++generation);
}

export function stopPhone() {
  Object.assign(st, { running: false, serial: null, frame: null });
}

/** Newest frame if it is newer than `after`. Asking for frames is what keeps the capture running. */
export function phoneFrame(after: number) {
  st.lastAsk = Date.now();
  return st.frame && st.seq > after ? { buf: st.frame, seq: st.seq, type: isPng(st.frame) ? 'image/png' : 'image/jpeg' } : null;
}

export function phoneStatus() {
  return { available: !!findAdb(), running: st.running, connected: !!st.frame, seq: st.seq, ms: st.ms, ageMs: st.frame ? Date.now() - st.at : null, error: st.error, reconnects: st.reconnects, format: st.format };
}
