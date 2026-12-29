// 앱에 내장된 역할(loom_contract::BUILTIN)로 새 에이전트 탭을 열어 바로 일을 맡기는 길.
// 어느 문서를 읽는지는 호스트(skill_bake의 system_preset)가 정한다. 탭을 여는 건 MainShell이다.

export const BUILTIN = "builtin";
export type BuiltinRole = "roles.system_security-review";

/** 새 탭이 보이고 프롬프트가 전달되면 끝난다. 거절 이유: `TABS`(탭 자리 없음), `NO_AGENT`(설치된 에이전트 없음), 또는 호스트의 코드. */
export type BuiltinRunner = (role: BuiltinRole, prompt: string) => Promise<void>;

let runner: BuiltinRunner | null = null;

/** MainShell이 한 번 건다. */
export function setBuiltinRunner(next: BuiltinRunner | null) {
  runner = next;
}

export const runBuiltinRole: BuiltinRunner = async (role, prompt) => {
  if (!runner) throw "FAILED";
  await runner(role, prompt);
};
