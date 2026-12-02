/**
 * Streams the phone's screen as H.264 by running scrcpy's own server on it (the same file scrcpy
 * uses, so nothing extra is installed). Screenshots over Wi-Fi take over a second each; this needs
 * a fraction of the data. The video goes straight to the page that asked and is never stored.
 */
import { t } from '../../../shared/i18n.ts';
import { randomInt } from 'node:crypto';
import { type ChildProcess, execFile, spawn } from 'node:child_process';
import fs from 'node:fs';
import net from 'node:net';
import path from 'node:path';
import { adb, ensureDevice, findAdb } from './phone.ts';

const REMOTE = '/data/local/tmp/draftlab-server.jar';
/** Start of our session ids. */
const MARK = '5d';
const FIRST_BYTE_MS = 10_000;
const IDLE_STOP_MS = 15_000;
const OPTIONS = ['audio=false', 'control=false', 'tunnel_forward=true', 'max_size=1600', 'max_fps=6', 'video_bit_rate=2500000', 'power_on=false', 'raw_stream=true', 'log_level=error'];

export class Unsupported extends Error {}

/** scrcpy's server and the version it insists on, when scrcpy sits next to adb. */
async function scrcpy(): Promise<{ jar: string; version: string }> {
  const bin = findAdb();
  const dir = bin ? path.dirname(bin) : '';
  const jar = path.join(dir, 'scrcpy-server');
  const exe = path.join(dir, process.platform === 'win32' ? 'scrcpy.exe' : 'scrcpy');
  if (!bin || !fs.existsSync(jar) || !fs.existsSync(exe)) throw new Unsupported(t('scrcpy가 없어 영상 전송을 쓸 수 없습니다.', 'Without scrcpy the video cannot be used.'));
  const out = await new Promise<string>((resolve) => execFile(exe, ['--version'], { windowsHide: true, timeout: 5000 }, (_e, stdout) => resolve(stdout)));
  const version = /scrcpy\s+v?(\d+(?:\.\d+)+)/.exec(out)?.[1];
  if (!version) throw new Unsupported(t('scrcpy 버전을 알 수 없습니다.', 'The scrcpy version is unknown.'));
  return { jar, version };
}

interface Session {
  socket: net.Socket;
  first: Buffer;
  close: () => void;
}
let current: Session | null = null;
let lastAsk = 0;
/** The page says it is still watching; without this the stream stops by itself. */
export const keepVideo = () => (lastAsk = Date.now());
export const videoBusy = () => current !== null;

function connect(port: number, stillRunning: () => boolean): Promise<{ socket: net.Socket; first: Buffer }> {
  const deadline = Date.now() + FIRST_BYTE_MS;
  return new Promise((resolve, reject) => {
    // adb accepts the connection before the phone listens, so only received data proves it works.
    const attempt = () => {
      if (Date.now() > deadline || !stillRunning()) return reject(new Error(t('휴대폰이 영상을 보내지 않습니다.', 'The phone sends no video.')));
      const s = net.connect(port, '127.0.0.1');
      let done = false;
      const timer = setTimeout(() => s.destroy(), Math.max(500, deadline - Date.now()));
      s.once('data', (first: Buffer) => {
        done = true;
        clearTimeout(timer);
        s.pause();
        resolve({ socket: s, first });
      });
      s.on('error', () => {});
      s.once('close', () => {
        clearTimeout(timer);
        if (!done) setTimeout(attempt, 150);
      });
    };
    attempt();
  });
}

export async function openVideo(): Promise<Session> {
  if (current) throw new Error(t('다른 창에서 이미 폰 화면을 읽고 있습니다.', 'Another window is already reading the phone.'));
  const { jar, version } = await scrcpy();
  const serial = await ensureDevice();
  await adb(['-s', serial, 'push', jar, REMOTE], 20_000);
  // A tunnel left over from a run that was killed; the mark keeps scrcpy's own tunnels out of this.
  for (const m of (await adb(['forward', '--list'])).toString().matchAll(/^(S+) (tcp:d+) localabstract:scrcpy_5dw{6}/gm))
    await adb(['-s', m[1], 'forward', '--remove', m[2]]).catch(() => {});
  const scid = MARK + randomInt(0, 0xffffff).toString(16).padStart(6, '0');
  const port = Number((await adb(['-s', serial, 'forward', 'tcp:0', `localabstract:scrcpy_${scid}`])).toString().trim());
  let child: ChildProcess | null = spawn(
    findAdb()!,
    ['-s', serial, 'shell', `CLASSPATH=${REMOTE}`, 'app_process', '/', 'com.genymobile.scrcpy.Server', version, `scid=${scid}`, ...OPTIONS],
    { windowsHide: true },
  );
  let said = '';
  const hear = (d: Buffer) => (said = (said + d.toString()).slice(-300));
  child.stdout!.on('data', hear);
  child.stderr!.on('data', hear);
  child.on('error', () => (child = null));
  child.on('exit', () => (child = null));
  const stopPhoneSide = () => {
    child?.kill();
    child = null;
    void adb(['-s', serial, 'forward', '--remove', `tcp:${port}`]).catch(() => {});
  };
  try {
    const { socket, first } = await connect(port, () => child !== null);
    keepVideo();
    const watchdog = setInterval(() => Date.now() - lastAsk > IDLE_STOP_MS && session.close(), 3000);
    const session: Session = {
      socket,
      first,
      close: () => {
        clearInterval(watchdog);
        socket.destroy();
        stopPhoneSide();
        if (current === session) current = null;
      },
    };
    socket.once('close', session.close);
    if (current) {
      session.close();
      throw new Error(t('다른 창에서 이미 폰 화면을 읽고 있습니다.', 'Another window is already reading the phone.'));
    }
    return (current = session);
  } catch (e) {
    stopPhoneSide();
    throw said.trim() ? new Error(`${(e as Error).message} (${said.trim().slice(0, 120)})`) : e;
  }
}
