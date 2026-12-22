import { createMemo, createSignal, For } from "solid-js";
import { can } from "../../services/host";
import { ModelPicker } from "../../shared/components/ModelPicker";
import { accountName, accountParts, relayParts, relayWord } from "../../shared/accounts";
import { forget, pickedOf, readModelKeys, refreshOptions, registry } from "../../shared/state/agentRegistry";
import { changeSetting, settingsView } from "../../shared/state/settings";
import * as css from "./RelayTargetPicker.css";

const RELAY_TARGET = "agents.relayTarget";

/** The agent whose relay target is being picked, and the button it was asked from. */
const [asked, setAsked] = createSignal<{ agent: string; from: HTMLElement | null } | null>(null);
const [account, setAccount] = createSignal("");
const [failure, setFailure] = createSignal("");
let open = () => {};

const targetOf = (agent: string): string => {
  const targets = settingsView().values[RELAY_TARGET] as Record<string, string> | undefined;
  return targets?.[agent] ?? "";
};

/** Every account a relay can go to: each agent that takes accounts, its own and its others. */
function accounts() {
  return (registry()?.agents ?? []).flatMap((a) => a.accounts
    ? [{ key: a.key, label: accountName(a.name, 0) }, ...a.accounts.map((x) => ({ key: x.key, label: accountName(a.name, x.n) }))]
    : []);
}

/** Opens the picker for where `agent`'s new sessions relay to, from the button just pressed. */
export function pickRelayTarget(agent: string) {
  const from = document.activeElement instanceof HTMLElement ? document.activeElement : null;
  const word = targetOf(agent);
  setAsked(() => ({ agent, from }));
  setAccount(() => relayParts(word).account || (accounts().find((a) => a.key !== agent)?.key ?? agent));
  setFailure(() => "");
  open();
}

async function save(agent: string, word: string): Promise<string | null> {
  if (!can("manage")) return "설정 변경에는 완전 권한이 필요합니다.";
  try {
    await changeSetting(RELAY_TARGET, { [agent]: word });
    return null;
  } catch {
    return "저장하지 못했어요. 잠시 뒤 다시 해 주세요.";
  }
}

/** The relay target picker: the shared model picker, the account under it deciding the provider,
 * so it shows models and efforts only. Mounted once in the shell; settings open it. */
export function RelayTargetPicker() {
  const provider = () => accountParts(account()).agent;
  const word = () => targetOf(asked()?.agent ?? "");
  // The picked model, when the saved target is on the account shown.
  const keys = () => {
    const { account: saved, model } = relayParts(word());
    return model && saved === account() ? [`${provider()}/${model}`] : [];
  };
  const read = readModelKeys(keys);
  const picked = createMemo(() => pickedOf(read().get(keys()[0] ?? "")) ?? { agent: provider(), model: "", effort: "" });
  const close = async (shut: () => void, next: string) => {
    const agent = asked()?.agent;
    if (!agent) return;
    const problem = await save(agent, next);
    if (problem) setFailure(() => problem);
    else shut();
  };
  return <ModelPicker title="릴레이 대상" agents={registry()?.agents ?? []} options={(agent) => registry()?.options[agent] ?? []}
    provider={provider()} picked={picked()} disabled={!can("manage")}
    anchor={() => asked()?.from ?? document.body} bind={(show) => { open = show; }}
    pick={async (p) => {
      const agent = asked()?.agent;
      if (!agent) return null;
      return save(agent, relayWord(account(), [p.model, p.effort].filter(Boolean).join("/")));
    }}
    remove={(agent, category, value) => void forget(agent, category, value)}
    refresh={(agent) => refreshOptions(agent)}
    footer={(shut) => <>
      <span class={css.label}>계정</span>
      <select class={css.account} aria-label="릴레이 계정" value={account()} disabled={!can("manage")}
        onChange={(e) => { setAccount(() => e.currentTarget.value); setFailure(() => ""); }}>
        <For each={accounts()} keyed={(a) => a.key}>{(a) => <option value={a().key}>{a().label}</option>}</For>
      </select>
      <button class={css.action} type="button" disabled={!can("manage")}
        data-tip="모델을 고르지 않아요. 같은 프로바이더면 세션의 모델 그대로, 다른 프로바이더면 역할 모델 노드의 그 프로바이더 첫 모델"
        onClick={() => void close(shut, account())}>계정만 정하기</button>
      <button class={css.action} type="button" disabled={!can("manage") || !word()}
        onClick={() => void close(shut, "")}>끄기</button>
      {failure() ? <span role="alert">{failure()}</span> : null}
    </>}/>;
}
