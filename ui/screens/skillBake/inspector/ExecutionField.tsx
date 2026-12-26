import { For, Show, onSettled } from "solid-js";
import { localDesktop } from "../../../services/host";
import type { RoleSettings } from "../../../services/bake";
import { directory, observeDirectory, rememberRuntime } from "../../../shared/state/hostDirectory";
import { work as w } from "../state/workspaceStore";
import * as css from "./ExecutionField.css";

export function ExecutionField(props:{owner:string}) {
  onSettled(() => localDesktop ? observeDirectory() : undefined);
  const target = () => w.settingOf(props.owner, "execution") as RoleSettings["execution"];
  const options = () => directory().flatMap(({host, runtime, layout}) => {
    const id = runtime();
    if (!id) return [];
    return (layout()?.workspaces ?? []).filter(ws => ws.folder).map(ws => ({
      value: id.id + "/" + ws.id,
      label: id.platform + "@" + id.id.slice(0, 8) + " · " + (ws.name || ws.folder),
      host, runtime: id.id, workspace: ws.id,
    }));
  });
  const selected = () => {
    const t = target();
    return t ? t.runtime + "/" + t.workspace : "";
  };
  function pick(value:string) {
    const choice = options().find(item => item.value === value);
    if (!value) w.setting(props.owner, "execution", undefined);
    else if (choice) {
      rememberRuntime(choice.runtime, choice.host);
      w.setting(props.owner, "execution", { runtime:choice.runtime, workspace:choice.workspace });
    }
  }
  return <label class={css.property}>
    <span class={css.propertyName}>워커 실행 위치</span>
    <select class={css.execution} disabled={!localDesktop} value={selected()} onChange={e => pick(e.currentTarget.value)}>
      <option value="" selected={!selected()}>로컬</option>
      <Show when={selected() && !options().some(item => item.value === selected())}>
        <option value={selected()} selected disabled>연결 대기 · {target()?.runtime.slice(0, 8)}</option>
      </Show>
      <For each={options()} keyed={item => item.value}>{item =>
        <option value={item().value} selected={selected() === item().value}>{item().label}</option>
      }</For>
    </select>
  </label>;
}
