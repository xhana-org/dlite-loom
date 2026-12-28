import type { Origin } from "../../services/agents";
import { responsive } from "../../shared/tokens/responsive";

/** On a touch keyboard Enter is a new line; the send button sends. */
export const touchTyping = typeof matchMedia === "function" && matchMedia(responsive.touch).matches;

export const errors: Record<string, string> = {
  path: "파일을 찾거나 읽을 수 없습니다. 경로와 작업 폴더를 확인하세요.",
  binary: "UTF-8 텍스트 파일만 미리 볼 수 있습니다.",
  large: "2 MiB 이하의 파일만 미리 볼 수 있습니다.",
  link: "이 링크를 열 수 없습니다. 대상 주소를 확인하세요.",
  mouse: "현재 터미널에서 이 위치로 클릭을 전달할 수 없습니다.",
  multiline: "현재 셸에서는 여러 줄을 안전하게 보낼 수 없습니다. 한 줄씩 전송하세요.",
  unsafe: "제어 문자를 제거하고 입력을 64 KiB 이내로 줄여 주세요.",
  busy: "입력 대기열이 가득 찼습니다. 잠시 후 다시 시도하세요.",
  held: "다른 곳(데스크톱 또는 다른 기기)에서 입력 중입니다. 잠시 후 다시 보내세요.",
  DENIED: "이 기기에는 입력 권한이 없습니다.",
  closed: "셸이 종료되었습니다.",
  drop: "제어 문자가 있거나 UTF-8이 아닌 경로는 셸에 입력할 수 없습니다.",
  SIZE: "10 MiB 이하의 파일만 첨부할 수 있습니다.",
  FOLDER: "작업 폴더가 열린 탭에서만 파일을 첨부할 수 있습니다.",
  TOO_LONG: "세션이 비정상이라 넘기지 못했습니다. 마지막 턴 하나가 넘겨줄 수 있는 줄 수를 넘어요.",
  RUNNING: "턴이 끝나거나 멈춘 뒤에 계정을 바꿀 수 있습니다.",
  attach: "파일을 첨부하지 못했습니다.",
  // Agent sessions.
  NO_SESSION: "이 탭에는 에이전트 세션이 없습니다. 먼저 시작하세요.",
  ENDED: "에이전트가 종료되었습니다. 다시 연결한 뒤 보내세요.",
  BUSY: "보낼 메시지가 너무 많이 쌓였습니다. 앞의 답을 기다린 뒤 보내세요.",
  FULL: "이 그룹에 더 둘 수 있는 에이전트 주소가 없습니다.",
  UNCONFIRMED: "처리 결과를 확인하지 못했습니다. 다시 보내기 전에 세션을 확인하세요.",
  NOT_CONNECTED: "이 에이전트가 실행되는 컴퓨터와 연결되어 있지 않아 보내지 못했습니다.",
  UNAVAILABLE: "이 워크스페이스의 프리셋에 진단 없이 저장된 버전이 없습니다. 스킬빌더에서 진단을 해결하세요.",
  // Plugins.
  PLUGIN_RUN: "플러그인의 스크립트를 실행하지 못했습니다. 실행할 프로그램(PowerShell, Python, Node 등)이 설치되어 있는지 확인하세요.",
  TABS: "이 워크스페이스에 탭을 더 열 수 없습니다. 다른 탭을 닫은 뒤 다시 시도하세요.",
  NO_AGENT: "검토를 맡길 에이전트가 없습니다. 에이전트를 설치한 뒤 다시 시도하세요.",
  resize: "터미널 크기를 조정하지 못했습니다.",
};

/** The user wrote it: typed it, or answered the agent's questions. */
export const byUser = (origin?: Origin) => !origin || origin.kind === "user" || origin.kind === "answer";

/** Who an agent-to-agent prompt came from, for its badge; null for the user's own. */
export function originLabel(origin?: Origin): string | null {
  if (!origin || origin.kind === "user") return null;
  if (origin.kind === "resume") return "자동 재개";
  if (origin.kind === "answer") return "질문 답변";
  const what = { request: "요청", response: "응답", command: "명령", notice: "중단 알림" }[origin.kind];
  return `${origin.from}의 ${what}`;
}

