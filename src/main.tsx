import { collectAndSend, currentUserId } from './collect.ts';
import { hasSession, UserError } from './crack.ts';
import { closePanel, showPanel } from './panel.tsx';
import { needsSubmission } from './posthog.ts';

/** What an account answered, stored under its hashed ID: declined, or when it last submitted. */
type Answer = 'declined' | number;

// PostHog takes a moment to store a submission, and until then the flag still asks for one.
const RECHECK_AFTER_MS = 60 * 60 * 1000;

let running = false;

function showFailure(error: unknown, retry: () => void): void {
  console.error('[crack-original-thumbnails]', error);
  showPanel(
    '전송하지 못했어요',
    <p>
      {error instanceof UserError
        ? error.message
        : '문제가 생겨 전송을 마치지 못했어요. 잠시 후 다시 시도해 주세요.'}
    </p>,
    [
      { label: '닫기', onClick: closePanel },
      { label: '다시 시도', onClick: retry, primary: true },
    ],
  );
}

async function start(): Promise<void> {
  running = true;
  const controller = new AbortController();
  const status = <output>계정을 확인하고 있어요…</output>;
  showPanel(
    '썸네일을 모으고 있어요',
    <>
      {status}
      <p>몇 분 걸릴 수 있어요. 끝날 때까지 이 탭을 열어 두세요.</p>
    </>,
    [{ label: '중단', onClick: () => controller.abort() }],
  );
  try {
    const { userId, sent } = await collectAndSend(controller.signal, (text) => {
      status.textContent = text;
    });
    GM_setValue(userId, Date.now() satisfies Answer);
    showPanel(
      sent ? '전송을 마쳤어요' : '이미 참여했어요',
      <p>
        {sent
          ? `오리지널 작품 ${sent.toLocaleString('ko-KR')}개의 썸네일과 영상 정보를 보냈어요. 고맙습니다!`
          : '이 계정은 지금 더 보낼 정보가 없어요. 고맙습니다!'}
      </p>,
      [{ label: '닫기', onClick: closePanel }],
    );
  } catch (error) {
    if (controller.signal.aborted) {
      closePanel();
      return;
    }
    showFailure(error, () => void start());
  } finally {
    running = false;
  }
}

function decline(userId: string): void {
  GM_setValue(userId, 'declined' satisfies Answer);
  closePanel();
}

function askForConsent(userId: string): void {
  if (running) {
    return;
  }
  showPanel(
    '크랙 오리지널 썸네일 수집에 참여할까요?',
    <>
      <p>
        크랙은 사용자마다 다른 썸네일을 보여줘요. 어떤 썸네일이 보이는지 분석할 수 있도록 내 계정의
        썸네일 정보를 보내 주세요.
      </p>
      <ul>
        <li>
          보내는 정보: 내 계정에 표시되는 크랙 오리지널 작품의 ID, 제목, 수정 시각, 성인 작품 여부,
          썸네일 이미지와 영상의 주소, 이미지 체크섬, 영상이 표시되는지 여부
        </li>
        <li>
          내 크랙 사용자 ID는 솔트를 더해 해시한 값으로만 보내요. 같은 계정은 항상 같은 값이 돼요.
        </li>
        <li>
          마지막으로 보낸 시각도 이 값과 함께 저장돼요. 참여한 뒤 크랙에 접속하면 이 값으로 다시
          보낼 필요가 있는지 확인하고, 필요할 때만 다시 동의를 구해요.
        </li>
        <li>세이프티 필터를 꺼 둔 계정은 성인 작품도 포함돼요.</li>
        <li>
          받는 곳: 이 스크립트 제작자의 PostHog(분석 서비스). 접속 IP는 PostHog 서버에 전달되지만
          저장되지 않아요.
        </li>
        <li>로그인 토큰은 크랙에만 쓰고, 대화 내용과 닉네임은 보내지 않아요.</li>
      </ul>
      <p>참여는 선택이고, 동의하기 전에는 아무것도 보내지 않아요.</p>
    </>,
    [
      { label: '참여 안 함', onClick: () => decline(userId) },
      { label: '동의하고 보내기', onClick: () => void start(), primary: true },
    ],
  );
}

async function runFromMenu(): Promise<void> {
  if (running) {
    return;
  }
  try {
    askForConsent(await currentUserId(new AbortController().signal));
  } catch (error) {
    showFailure(error, () => void runFromMenu());
  }
}

// Only accounts that agreed before are looked up in PostHog: the others were promised that nothing
// is sent until they agree.
async function askIfNeeded(): Promise<void> {
  const { signal } = new AbortController();
  const userId = await currentUserId(signal);
  const answer = GM_getValue<Answer | undefined>(userId);
  if (answer === 'declined') {
    return;
  }
  if (answer !== undefined) {
    const recent = Date.now() - answer < RECHECK_AFTER_MS;
    if (recent || !(await needsSubmission(userId, signal))) {
      return;
    }
  }
  askForConsent(userId);
}

GM_registerMenuCommand('썸네일 수집 실행', () => void runFromMenu());
if (hasSession()) {
  askIfNeeded().catch((error: unknown) => console.error('[crack-original-thumbnails]', error));
}
