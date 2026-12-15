import { responsive } from "../../shared/tokens/responsive";
import type { Frame } from "../../services/terminal";

/** On a touch keyboard Enter is a new line; the send button sends. */
export const touchTyping = typeof matchMedia === "function" && matchMedia(responsive.touch).matches;

export const activityLabels = {
  choice: "선택 대기",
  idle: "입력 대기",
  ended: "셸 종료",
  surface: "터미널 화면",
  prompt: "입력 대기",
  editing: "프롬프트",
  progress: "진행 표시",
  group: "출력",
  output: "출력",
};

export const errors: Record<string, string> = {
  path: "파일을 찾거나 읽을 수 없습니다. 경로와 작업 폴더를 확인하세요.",
  binary: "UTF-8 텍스트 파일만 미리 볼 수 있습니다.",
  large: "2 MiB 이하의 파일만 미리 볼 수 있습니다.",
  link: "이 링크를 열 수 없습니다. 대상 주소를 확인하세요.",
  mouse: "현재 터미널에서 이 위치로 클릭을 전달할 수 없습니다.",
  editor: "에이전트 입력칸이 준비되고 커서가 한 줄 초안 끝에 있을 때 전송할 수 있습니다.",
  sending: "보고 전송과 입력 복원이 끝날 때까지 기다려 주세요.",
  multiline: "현재 셸에서는 여러 줄을 안전하게 보낼 수 없습니다. 한 줄씩 전송하세요.",
  unsafe: "제어 문자를 제거하고 입력을 64 KiB 이내로 줄여 주세요.",
  busy: "입력 대기열이 가득 찼습니다. 잠시 후 다시 시도하세요.",
  held: "다른 곳(데스크톱 또는 다른 기기)에서 입력 중입니다. 잠시 후 다시 보내세요.",
  DENIED: "이 기기에는 입력 권한이 없습니다.",
  closed: "셸이 종료되었습니다.",
  drop: "제어 문자가 있거나 UTF-8이 아닌 경로는 셸에 입력할 수 없습니다.",
  SIZE: "10 MiB 이하의 파일만 첨부할 수 있습니다.",
  FOLDER: "작업 폴더가 열린 탭에서만 파일을 첨부할 수 있습니다.",
  attach: "파일을 첨부하지 못했습니다.",
  choice: "고른 모델이나 effort를 이 CLI에 쓸 수 없습니다. 선택을 확인하세요.",
  draft: "터미널에 입력 중인 명령이 있습니다. 터미널에서 먼저 확인해 주세요.",
  launch: "셸 프롬프트가 보일 때 에이전트를 시작할 수 있습니다.",
  stale_menu: "CLI 화면이 변경되었습니다. 선택지를 다시 확인하세요.",
  resize: "터미널 크기를 조정하지 못했습니다.",
  // An agent with no details key keeps its fold as it is; nothing to report.
  expand: "",
};

export const terminalKeys = [
  ["↑", "ArrowUp"],
  ["↓", "ArrowDown"],
  ["←", "ArrowLeft"],
  ["→", "ArrowRight"],
  ["Enter", "Enter"],
  ["Esc", "Escape"],
  ["Tab", "Tab"],
  ...Array.from("1234567890", digit => [digit, digit] as const),
] as const;

/** What the sidebar dot shows for a tab: an agent working, asking to pick, or neither. */
export type Reported = "busy" | "choice" | null;

/** The dot state a frame implies; other states keep the last one. */
export function reportOf(frame: Frame, last: Reported): Reported {
  const state = frame.activity.state;
  if (frame.ended || ["idle", "prompt", "editing"].includes(state)) return null;
  if (state === "choice") return "choice";
  if (state === "progress" || state === "output") return "busy";
  return last;
}
