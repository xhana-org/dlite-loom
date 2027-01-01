// 보이는 워크스페이스의 새 터미널 탭에서 명령 하나를 치는 길(계정 로그인, 프로바이더 설치, git fetch).
// 탭을 여는 건 MainShell이고, 탭과 무관한 곳은 여기로 부른다.

export type TerminalRun = {
  command: string;
  /** 이 계정의 에이전트 CLI로 로그인된 셸에서 친다. */
  account?: string;
  /** 셸의 환경 변수에 더할 것. */
  env?: [string, string][];
  /** 명령이 끝나 프롬프트가 돌아왔거나, 셸이 끝났거나, 탭이 닫혔을 때 한 번. `ok`: 프롬프트가 돌아왔고 셸이 실패를 알리지 않았다. */
  done?: (ok: boolean) => void;
};

/** 탭은 지금 화면 뒤에 열린다. 돌려준 함수가 그 탭을 보인다. 탭을 열 자리가 없으면 null. */
export type TerminalRunner = (run: TerminalRun) => (() => void) | null;

let runner: TerminalRunner | null = null;

/** MainShell이 한 번 건다. */
export function setTerminalRunner(next: TerminalRunner | null) {
  runner = next;
}

export const runInNewTerminal: TerminalRunner = run => runner?.(run) ?? null;
