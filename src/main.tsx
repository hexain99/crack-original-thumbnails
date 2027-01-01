import { collectAndSend } from './collect.ts';
import { hasSession, UserError } from './crack.ts';
import { closePanel, showPanel } from './panel.tsx';

let running = false;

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
    const sent = await collectAndSend(controller.signal, (text) => {
      status.textContent = text;
    });
    GM_setValue('answer', 'sent');
    showPanel(
      '전송을 마쳤어요',
      <p>
        오리지널 작품 {sent.toLocaleString('ko-KR')}개의 썸네일과 영상 정보를 보냈어요. 고맙습니다!
      </p>,
      [{ label: '닫기', onClick: closePanel }],
    );
  } catch (error) {
    if (controller.signal.aborted) {
      closePanel();
      return;
    }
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
        { label: '다시 시도', onClick: () => void start(), primary: true },
      ],
    );
  } finally {
    running = false;
  }
}

function decline(): void {
  GM_setValue('answer', 'declined');
  closePanel();
}

function askForConsent(): void {
  if (running) {
    return;
  }
  showPanel(
    '크랙 오리지널 썸네일 수집에 참여할까요?',
    <>
      <p>
        크랙은 사용자마다 다른 썸네일을 보여줘요. 어떤 썸네일이 보이는지 분석할 수 있도록 내 계정의
        썸네일 정보를 한 번 보내 주세요.
      </p>
      <ul>
        <li>
          보내는 정보: 내 계정에 표시되는 크랙 오리지널 작품의 ID, 제목, 수정 시각, 성인 작품 여부,
          썸네일 이미지와 영상의 주소, 이미지 체크섬, 영상이 표시되는지 여부
        </li>
        <li>
          내 크랙 사용자 ID는 솔트를 더해 해시한 값으로만 보내요. 같은 계정은 항상 같은 값이 돼요.
        </li>
        <li>세이프티 필터를 꺼 둔 계정은 성인 작품도 포함돼요.</li>
        <li>
          받는 곳: 이 스크립트 제작자의 PostHog(분석 서비스). 접속 IP도 PostHog 서버에 전달돼요.
        </li>
        <li>로그인 토큰은 크랙에만 쓰고, 대화 내용과 닉네임은 보내지 않아요.</li>
      </ul>
      <p>참여는 선택이고, 동의하기 전에는 아무것도 모으거나 보내지 않아요.</p>
    </>,
    [
      { label: '참여 안 함', onClick: decline },
      { label: '동의하고 보내기', onClick: () => void start(), primary: true },
    ],
  );
}

GM_registerMenuCommand('썸네일 수집 실행', askForConsent);
if (!GM_getValue('answer') && hasSession()) {
  askForConsent();
}
