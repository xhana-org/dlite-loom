import { createMemo, createSignal, For, onSettled, Show } from "solid-js";
import { native } from "../../../services/external";
import { saveUsageHistory, usageHistory, type UsageHistory } from "../../../services/usage";
import { hosts, isOrchestrator } from "../state/graph";
import { catalogChoices, choiceKey, defaultCatalog, remember } from "../state/models";
import { work as w } from "../state/workspaceStore";
import { grow, muted } from "../Workspace.css";
import * as css from "./Inspector.css";

// "When to use" history lives in the app data folder and is shared across projects.
const [history, setHistory] = createSignal<UsageHistory>({});
let loaded = false;
function load() {
  if (loaded || !native) return;
  loaded = true;
  usageHistory().then((h) => setHistory(() => h), () => { loaded = false; });
}
function record(key: string, when: string) {
  const current = history();
  const next = remember(current, key, when);
  if (next === current) return;
  setHistory(() => next);
  if (native) void saveUsageHistory(next).catch(() => {});
}

export function Models() {
  onSettled(() => { load(); });
  const options = createMemo(() => catalogChoices(w.state.project.catalog ?? defaultCatalog),
    { name: "Models.options" });
  const host = createMemo(() => {
    const id = w.node ? hosts(w.state.project, w.node.id)[0] : undefined;
    return w.state.project.nodes.find((n) => n.id === id);
  }, { name: "Models.host" });
  const stale = createMemo(() => (w.node?.choices ?? []).filter((c) =>
    !c.off && !options().some((o) => choiceKey(o) === choiceKey(c))), { name: "Models.stale" });
  return (
    <div class={css.section}>
      <strong>사용할 모델</strong>
      <span class={muted}>
        <Show when={host()} fallback="역할 위로 끌어 붙이면 그 역할에 일을 보내는 문서에 들어갑니다.">
          {host()?.name}에 일을 보내는 문서에 체크한 모델만 들어갑니다.
        </Show>
      </span>
      <Show when={isOrchestrator(w.state.rules,w.state.project, host()?.id ?? "")}>
        <span role="alert">오케스트레이터에는 모델을 붙일 수 없습니다.</span>
      </Show>
      <For each={options()}>
        {(o) => {
          const key = choiceKey(o);
          const choice = () => w.node?.choices?.find((c) => choiceKey(c) === key);
          const checked = () => !!choice() && !choice()?.off;
          const suggestions = () => [...new Set([...(history()[key] ?? []), ...(o.note?.split("\n") ?? [])])];
          return (
            <div class={css.model} data-checked={checked() ? "true" : "false"}>
              <label class={css.check}>
                <input type="checkbox" checked={checked()} onChange={() => w.toggleChoice(o)} />
                <span>{key}</span>
              </label>
              <input class={css.note} aria-label={key + " 사용 경우"} list={"when-" + key}
                placeholder={o.note ?? "언제 쓸지"} value={choice()?.when ?? ""}
                onInput={(e) => w.choiceWhen(o, e.currentTarget.value)}
                onChange={(e) => record(key, e.currentTarget.value)} />
              <datalist id={"when-" + key}>
                <For each={suggestions()}>{(t) => <option value={t} />}</For>
              </datalist>
            </div>
          );
        }}
      </For>
      <For each={stale()}>
        {(c) => (
          <div class={css.row}>
            <span class={[grow, muted]}>{choiceKey(c)} · 모델 정의에 없음</span>
            <button aria-label="선택 해제" onClick={() => w.toggleChoice(c)}>×</button>
          </div>
        )}
      </For>
      <span class={muted}>모델 목록은 문서 화면에서 탭 들여쓰기로 수정합니다.</span>
    </div>
  );
}
