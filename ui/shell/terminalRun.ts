// 열린 워크스페이스의 새 터미널 탭에서 명령 하나를 치는 길. 탭을 여는 건 MainShell이고, 탭과 무관한
// 곳(설정 창의 계정 로그인)은 여기로 부른다.

/** `command`를 새 터미널 탭에서 친다. `account`면 그 계정의 에이전트 CLI로 로그인된 셸에서. */
export type TerminalRunner = (command: string, account?: string) => boolean;

let runner: TerminalRunner | null = null;

/** MainShell이 한 번 건다. */
export function setTerminalRunner(next: TerminalRunner | null) {
  runner = next;
}

/** 보이는 워크스페이스의 새 터미널 탭에서 친다. 워크스페이스가 없으면 false. */
export const runInNewTerminal: TerminalRunner = (command, account) => runner?.(command, account) ?? false;
