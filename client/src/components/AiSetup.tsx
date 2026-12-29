import { type ReactNode, useEffect, useRef, useState } from 'react';
import { GROQ_MODELS } from '../../../shared/dapty/models.ts';
import { t } from '../../../shared/i18n.ts';
import { copied, findKey, forgetKey, KEY_PAGE, saveKey, setAi, troubleOf, useAi } from '../lib/ai.ts';
import { native } from '../lib/native.ts';

/** Dapty's AI chat: three steps to the player's own free key, and once it is in, the few things there are to set. */
export function AiSetup({ inChat = false, onReady }: { /** Opened from the chat itself. */ inChat?: boolean; onReady?: () => void }) {
  const ai = useAi();
  return (
    <div className="ai">
      {ai.key ? <Ready inChat={inChat} /> : <Steps onReady={onReady} />}
      <details className="more">
        <summary>{t('내 대화는 어디로 가나요?', 'Where does my chat go?')}</summary>
        <p>
          {t(
            '직접 적어 보낸 대화와, 댑티가 답하려고 찾아본 내 브롤러와 전적이 AI 회사 Groq로 가요. 게임 이름과 태그는 보내지 않아요. Groq는 문제를 확인해야 할 때 최대 30일 동안 보관할 수 있어요.',
            'What you type goes to the AI company Groq, with the brawlers and games of yours that Dapty looks up to answer. Your game name and tag do not. Groq may keep it for up to 30 days when it has to look into a problem.',
          )}
        </p>
        <p>
          {t('키는 이 기기에만 저장돼요.', 'The key is kept on this device only.')} {!native() && t('여러 사람이 쓰는 컴퓨터에는 넣지 마세요.', 'Do not enter it on a computer other people use.')}
        </p>
      </details>
    </div>
  );
}

type Step = 1 | 2 | 3;

function Steps({ onReady }: { onReady?: () => void }) {
  const ai = useAi();
  const [step, setStep] = useState<Step>(ai.adult ? 2 : 1);
  const [young, setYoung] = useState(false);
  /** Groq was opened from here: coming back means the key is probably copied. */
  const away = useRef(false);
  useEffect(() => {
    const back = () => {
      if (document.hidden || !away.current) return;
      away.current = false;
      setStep(3);
    };
    document.addEventListener('visibilitychange', back);
    window.addEventListener('focus', back);
    return () => {
      document.removeEventListener('visibilitychange', back);
      window.removeEventListener('focus', back);
    };
  }, []);

  const part = (n: Step, title: string, body: ReactNode) => (
    <li className={`step${step === n ? ' now' : step > n ? ' done' : ''}`} aria-current={step === n ? 'step' : undefined}>
      <span className="step-no" aria-hidden>
        {step > n ? <Tick /> : n}
      </span>
      <div className="step-body">
        <h4>{step > n ? <button onClick={() => setStep(n)}>{title}</button> : title}</h4>
        {step === n && body}
      </div>
    </li>
  );

  return (
    <>
      <p className="ai-pitch">{t('무료 키를 한 번만 넣으면 댑티와 자유롭게 대화할 수 있어요.', 'Enter a free key once and talk with Dapty freely.')}</p>
      <ol className="steps">
        {part(
          1,
          t('만 18세 이상인가요?', 'Are you 18 or older?'),
          <>
            <p className="muted">{t('AI를 빌려주는 Groq의 규칙이에요.', 'A rule of Groq, the company that lends the AI.')}</p>
            {young && <p className="ok-note">{t('괜찮아요. 댑티의 기본 답변은 키 없이 그대로 쓸 수 있어요.', 'That is fine. Dapty’s built-in answers work without a key.')}</p>}
            <div className="row">
              <button
                className="btn primary"
                onClick={() => {
                  setAi({ adult: true });
                  setStep(2);
                }}
              >
                {t('네, 만 18세 이상이에요', 'Yes, I am 18 or older')}
              </button>
              <button className="btn ghost" onClick={() => setYoung(true)}>
                {t('아니요', 'No')}
              </button>
            </div>
          </>,
        )}
        {part(2, t('Groq에서 키 만들기', 'Make a key at Groq'), <MakeKey onOpen={() => (away.current = true)} onDone={() => setStep(3)} />)}
        {part(3, t('키 붙여넣기', 'Paste the key'), <PasteKey onReady={onReady} />)}
      </ol>
    </>
  );
}

function MakeKey({ onOpen, onDone }: { onOpen: () => void; onDone: () => void }) {
  const [sent, setSent] = useState(false);
  return (
    <>
      <p className="muted">{t('키는 AI를 쓰는 이용권이에요. 돈은 들지 않아요.', 'The key is your pass to the AI. It costs nothing.')}</p>
      <div className="keymap">
        {/* What the page at Groq looks like, with the button to press. */}
        <div className="keymap-page" aria-hidden>
          <b>API Keys</b>
          <span className="keymap-button">+ Create API Key</span>
          <i />
          <i />
        </div>
        <ul>
          <li>{t('Groq에 가입하거나 로그인해요.', 'Sign up or log in at Groq.')}</li>
          <li>{t('‘Create API Key’를 누르고 이름을 아무거나 적어요.', 'Press “Create API Key” and type any name.')}</li>
          <li>{t('키가 나오면 바로 복사해요. 창을 닫으면 다시 볼 수 없어요.', 'Copy the key as soon as it shows. Once closed, it cannot be seen again.')}</li>
        </ul>
      </div>
      <div className="row">
        <a className="btn hot holo" href={KEY_PAGE} target="_blank" rel="noreferrer" onClick={onOpen}>
          {t('Groq 열기', 'Open Groq')}
        </a>
        <button className="btn ghost" onClick={onDone}>
          {t('키를 복사했어요', 'I copied the key')}
        </button>
      </div>
      <details className="more">
        <summary>{t('사람 확인에서 막혔나요?', 'Stuck at the human check?')}</summary>
        <p>{t('크롬이나 엣지처럼 평소 쓰는 브라우저에서 열어 주세요. VPN이나 광고 차단을 쓰고 있다면 잠깐 꺼 주세요.', 'Open the page in the browser you normally use, such as Chrome or Edge. If you use a VPN or an ad blocker, turn it off for a moment.')}</p>
        <button className="btn small-btn" onClick={() => void navigator.clipboard?.writeText(KEY_PAGE).then(() => setSent(true), () => {})}>
          {sent ? t('주소를 복사했어요', 'Address copied') : t('Groq 주소 복사', 'Copy the address')}
        </button>
      </details>
    </>
  );
}

function PasteKey({ onReady }: { onReady?: () => void }) {
  const [text, setText] = useState('');
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState('');
  const box = useRef<HTMLInputElement>(null);

  const check = async (from: string) => {
    const key = findKey(from);
    if (!key) return setProblem(t('키를 찾지 못했어요. gsk_로 시작하는 글자를 처음부터 끝까지 복사해 주세요.', 'No key found. Copy all of the text that starts with gsk_.'));
    setBusy(true);
    setProblem('');
    try {
      await saveKey(key);
      onReady?.();
    } catch (e) {
      setProblem(troubleOf(e).text);
      setBusy(false);
    }
  };
  const paste = async () => {
    const got = await copied();
    if (got !== null) return check(got);
    setProblem(t('이 브라우저에서는 자동으로 붙여넣을 수 없어요. 아래 칸을 길게 눌러 붙여넣어 주세요.', 'This browser does not allow pasting for you. Press and hold the box below and paste.'));
    box.current?.focus();
  };

  return (
    <>
      <button className="btn hot holo" disabled={busy} onClick={paste}>
        {busy ? t('키를 확인하고 있어요…', 'Checking the key…') : t('복사한 키 붙여넣기', 'Paste the copied key')}
      </button>
      <input
        ref={box}
        type="password"
        value={text}
        disabled={busy}
        placeholder={t('또는 여기에 직접 붙여넣기', 'Or paste it here yourself')}
        aria-label={t('Groq 키', 'Groq key')}
        autoComplete="off"
        spellCheck={false}
        onChange={(e) => {
          setText(e.target.value);
          // A whole key is checked by itself: there is nothing more to press.
          if (findKey(e.target.value)) void check(e.target.value);
        }}
        onKeyDown={(e) => e.key === 'Enter' && void check(text)}
      />
      {problem && (
        <p className="error small" role="alert">
          {problem}
        </p>
      )}
    </>
  );
}

/** The key is in: on or off, which model, and how to take it out again. */
function Ready({ inChat }: { inChat: boolean }) {
  const ai = useAi();
  return (
    <>
      <div className="ai-on">
        <button type="button" className="switch" role="switch" aria-checked={ai.on} onClick={() => setAi({ on: !ai.on })}>
          <i />
          <span>{ai.on ? t('AI가 답해요', 'AI answers') : t('기본 답변만 써요', 'Built-in answers only')}</span>
        </button>
        {ai.today.answers > 0 && <span className="muted small">{t(`오늘 답변 ${ai.today.answers}개`, `${ai.today.answers} answers today`)}</span>}
      </div>
      <div className="picks two" role="radiogroup" aria-label={t('답하는 모델', 'Model')}>
        {GROQ_MODELS.map((m) => (
          <button key={m.id} type="button" role="radio" aria-checked={ai.model === m.id} className={ai.model === m.id ? 'on' : ''} onClick={() => setAi({ model: m.id })}>
            <b>{t(m.ko, m.en)}</b>
            <span>{m.name}</span>
          </button>
        ))}
      </div>
      <p className="small muted">{t('무료 한도는 모델마다 따로 있어요. 하나를 다 쓰면 다른 모델로 바꿔 보세요.', 'Each model has a free limit of its own. When one is used up, try the other.')}</p>
      <div className="row">
        {!inChat && (
          <a className="btn primary small-btn" href="#dapty">
            {t('댑티와 대화하기', 'Talk with Dapty')}
          </a>
        )}
        <a className="btn ghost small-btn" href="https://console.groq.com/settings/limits" target="_blank" rel="noreferrer">
          {t('내 한도 보기', 'See my limits')}
        </a>
        <button type="button" className="btn ghost small-btn" onClick={forgetKey}>
          {t('키 지우기', 'Forget the key')}
        </button>
      </div>
    </>
  );
}

const Tick = () => (
  <svg viewBox="0 0 24 24" width="16" height="16">
    <path d="M5 12.5 10 17.5 19 7" fill="none" stroke="currentColor" strokeWidth="3" strokeLinecap="square" />
  </svg>
);
