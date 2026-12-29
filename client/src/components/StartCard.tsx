import { t } from '../../../shared/i18n.ts';
import { useEffect, useState } from 'react';
import { native, nativeStatus } from '../lib/native.ts';
import { Reactor } from './Reactor.tsx';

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

/** Several pages listen at once, and one of them closing must not silence the others. */
const watching = new Set<() => void>();

export function useNative() {
  const [st, setSt] = useState(nativeStatus);
  useEffect(() => {
    const onShow = () => setSt(nativeStatus());
    watching.add(onShow);
    window.__onNativeStatus = () => watching.forEach((f) => f());
    document.addEventListener('visibilitychange', onShow);
    return () => {
      document.removeEventListener('visibilitychange', onShow);
      watching.delete(onShow);
    };
  }, []);
  return { st, refresh: () => setSt(nativeStatus()) };
}

/** Inside the Android app: the one button that matters, with the steps that lead up to it. */
export function StartCard({ hasCollection }: { hasCollection: boolean }) {
  const { st } = useNative();
  const update = useUpdate(st?.version);
  const n = native();
  if (!n || !st) return <AppLink />;
  return (
    <section className="go">
      {update && (
        <button className="btn" onClick={() => n.openUrl(`https://github.com/${REPO}/releases/latest`)}>
          {t(`새 버전 ${update} 받기`, `Get the new version ${update}`)}
        </button>
      )}
      {st.running ? (
        <>
          <Reactor label={t('게임 화면을 읽는 중', 'Reading the game screen')} busy />
          <p className="go-text">
            {t(
              '게임 화면을 읽고 있어요. 경쟁전 밴/픽 화면이 뜨면 위쪽 가운데에 추천 바가 나타나고 전투가 시작되면 사라져요.',
              'Reading the game screen. When the ranked ban/pick screen opens, the advice bar appears at the top in the middle, and it goes away when the battle starts.',
            )}
          </p>
          <button className="btn" onClick={() => n.stop()}>
            {t('끄기', 'Stop')}
          </button>
        </>
      ) : (
        <>
          {st.overlayAllowed ? (
            <>
              <Reactor
                label={t('드래프트 시작', 'Start a draft')}
                onClick={() => n.start()}
                note={t(
                  '화면 캡처를 허용할지 물으면 ‘전체 화면’을 고르세요. 화면은 폰 안에서만 읽고 저장하거나 보내지 않아요.',
                  'When asked about screen capture, choose “Entire screen”. The screen is read on the phone only, never saved or sent.',
                )}
              />
            </>
          ) : (
            <>
              <Reactor
                plain
                label={t('표시 허용하러 가기', 'Go and allow it')}
                onClick={() => n.openOverlaySettings()}
                note={t(
                  '‘제한된 설정’이라고 막히면 앱 정보 오른쪽 위 점 세 개에서 ‘제한된 설정 허용’을 먼저 눌러 주세요.',
                  'If it says “Restricted setting”, first tap “Allow restricted settings” under the three dots at the top right of App info.',
                )}
              />
              <button className="btn ghost small-btn" onClick={() => n.openAppInfo()}>
                {t('앱 정보 열기', 'Open App info')}
              </button>
            </>
          )}
          <ol className="go-steps">
            <li className={st.overlayAllowed ? 'done' : ''}>
              <b>{st.overlayAllowed ? '✓' : 1}</b>
              <span>{t('다른 앱 위에 표시 허용', 'Allow drawing over other apps')}</span>
            </li>
            <li className={hasCollection ? 'done' : ''}>
              <b>{hasCollection ? '✓' : 2}</b>
              <span>{t('내 브롤러 불러오기 (선택)', 'Load my brawlers (optional)')}</span>
            </li>
          </ol>
        </>
      )}
    </section>
  );
}

/** On an Android phone's browser: where to get the app that reads the screen by itself. */
export function AppLink() {
  if (!REPO || !/Android/i.test(navigator.userAgent)) return null;
  return (
    <section className="go">
      <a className="btn hot" href={`https://github.com/${REPO}/releases/latest/download/DraftLab.apk`}>
        {t('안드로이드 앱 받기', 'Get the Android app')}
      </a>
      <p className="small muted">
        {t('앱은 게임 위에 떠서 픽 화면을 자동으로 읽어요. 이 페이지에서는 픽을 직접 눌러 넣을 수 있어요.', 'The app floats over the game and reads the pick screen by itself. On this page you tap the picks in yourself.')}
      </p>
    </section>
  );
}
