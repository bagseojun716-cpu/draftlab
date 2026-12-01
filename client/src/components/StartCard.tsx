import { useEffect, useState } from 'react';
import { native, nativeStatus } from '../lib/native.ts';

const REPO = import.meta.env.VITE_REPO;
const newer = (a: string, b: string) => {
  const [x, y] = [a, b].map((v) => v.split('.').map(Number));
  for (let i = 0; i < 3; i++) if ((x[i] || 0) !== (y[i] || 0)) return (x[i] || 0) > (y[i] || 0);
  return false;
};

/** The version published on GitHub, when it is newer than this one. */
function useUpdate(version: string | undefined): string | null {
  const [tag, setTag] = useState<string | null>(null);
  useEffect(() => {
    if (!REPO || !version) return;
    fetch(`https://api.github.com/repos/${REPO}/releases/latest`)
      .then((r) => (r.ok ? r.json() : null))
      .then((r: { tag_name?: string } | null) => {
        const v = r?.tag_name?.replace(/^v/, '');
        if (v && /^\d+\.\d+\.\d+$/.test(v) && newer(v, version)) setTag(v);
      })
      .catch(() => {});
  }, [version]);
  return tag;
}

/** Inside the Android app: turns the on-screen helper on and off. */
export function StartCard() {
  const [st, setSt] = useState(nativeStatus);
  useEffect(() => {
    window.__onNativeStatus = () => setSt(nativeStatus());
    const onShow = () => setSt(nativeStatus());
    document.addEventListener('visibilitychange', onShow);
    return () => {
      document.removeEventListener('visibilitychange', onShow);
      delete window.__onNativeStatus;
    };
  }, []);
  const update = useUpdate(st?.version);
  const n = native();
  if (!n || !st) return null;
  const updateLine = update && (
    <p className="warn">
      새 버전 {update}이 나왔어요.{' '}
      <button className="btn small-btn" onClick={() => n.openUrl(`https://github.com/${REPO}/releases/latest`)}>
        받으러 가기
      </button>
    </p>
  );
  if (st.running)
    return (
      <section className="panel start">
        <h3>게임 화면을 읽고 있어요</h3>
        <p>브롤스타즈로 돌아가세요. 경쟁전 밴/픽 화면이 뜨면 추천 창이 나타나고 전투가 시작되면 사라져요.</p>
        <button className="btn" onClick={() => n.stop()}>
          끄기
        </button>
      </section>
    );
  return (
    <section className="panel start">
      <h3>게임 위에서 쓰기</h3>
      {updateLine}
      {!st.overlayAllowed ? (
        <>
          <ol className="steps">
            <li>
              <b>다른 앱 위에 표시</b>를 허용해 주세요. 추천 창을 게임 위에 띄우는 데 필요해요.
            </li>
            <li className="muted">
              ‘제한된 설정’이라고 나오면 <b>앱 정보</b> 오른쪽 위 점 세 개에서 ‘제한된 설정 허용’을 먼저 눌러 주세요.
            </li>
          </ol>
          <button className="btn primary" onClick={() => n.openOverlaySettings()}>
            다른 앱 위에 표시 허용
          </button>
          <button className="btn ghost" onClick={() => n.openAppInfo()}>
            앱 정보 열기
          </button>
        </>
      ) : (
        <>
          <p>시작을 누르면 안드로이드가 화면 캡처를 허용할지 물어봐요. ‘전체 화면’을 고르고 허용해 주세요. 화면은 폰 안에서만 읽고 저장하거나 보내지 않아요.</p>
          <button className="btn primary" onClick={() => n.start()}>
            시작
          </button>
        </>
      )}
    </section>
  );
}

/** On an Android phone's browser: where to get the app that reads the screen by itself. */
export function AppLink() {
  if (!REPO || !/Android/i.test(navigator.userAgent)) return null;
  return (
    <section className="panel start">
      <p>게임 화면을 자동으로 읽으려면 안드로이드 앱을 설치하세요. 이 페이지에서는 픽을 직접 눌러 넣을 수 있어요.</p>
      <a className="btn" href={`https://github.com/${REPO}/releases/latest/download/DraftLab.apk`}>
        안드로이드 앱 받기
      </a>
    </section>
  );
}
