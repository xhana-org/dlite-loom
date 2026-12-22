// 계정 이름의 한 곳. 키(`claude:1`)는 백엔드 것이고, 사람이 읽는 이름은 에이전트 이름에 번호를 붙인다.

/** 에이전트 자기 계정(0)은 이름 그대로, 다른 계정은 번호를 붙여(`Claude:1`). */
export const accountName = (name: string, n: number) => (n ? `${name}:${n}` : name);

/** 계정 키(`codex:1`)를 에이전트 키와 번호로. */
export function accountParts(key: string): { agent: string; n: number } {
  const [agent = "", n = ""] = key.split(":");
  return { agent, n: Number(n) || 0 };
}

/** 에이전트 키와 번호를 계정 키로. */
export const accountKey = (agent: string, n: number) => (n ? `${agent}:${n}` : agent);

/** 릴레이 대상 낱말(`codex:1/gpt-5/high`): 계정 키, 그 뒤에 고른 모델·effort가 있으면 그것. 읽는 판단은
 * 백엔드(agent_session)이고 여기선 보이고 짓기만 한다. */
export function relayParts(word: string): { account: string; model: string } {
  const at = word.indexOf("/");
  return at < 0 ? { account: word, model: "" } : { account: word.slice(0, at), model: word.slice(at + 1) };
}

/** 계정 키와 고른 모델(에이전트 뒤 `model/effort`, 없으면 "")로 릴레이 대상 낱말. */
export const relayWord = (account: string, model: string) => (model ? `${account}/${model}` : account);

/** 보이는 이름: `Codex:1 · gpt-5/high`. 빈 낱말은 null. */
export function relayName(word: string, agents: readonly { key: string; name: string }[]): string | null {
  if (!word) return null;
  const { account, model } = relayParts(word);
  const { agent, n } = accountParts(account);
  const name = accountName(agents.find((a) => a.key === agent)?.name ?? agent, n);
  return model ? `${name} · ${model}` : name;
}
