import ChevronDown from "@lucide/solid/icons/chevron-down";
import { createSignal, For, onCleanup, onSettled, Show } from "solid-js";
import { localDesktop } from "../../../services/host";
import type { RoleSettings } from "../../../services/bake";
import { Dropdown } from "../../../shared/components/Dropdown";
import { WheelPicker } from "../../../shared/components/WheelPicker";
import { directory, observeDirectory, rememberRuntime } from "../../../shared/state/hostDirectory";
import { responsive } from "../../../shared/tokens/responsive";
import { work as w } from "../state/workspaceStore";
import * as css from "./ExecutionField.css";

export function ExecutionField(props:{owner:string}) {
  if (localDesktop) onCleanup(observeDirectory());
  const media = window.matchMedia(responsive.compact);
  const [compact, setCompact] = createSignal(media.matches);
  onSettled(() => {
    const sync = () => setCompact(() => media.matches);
    media.addEventListener("change", sync);
    return () => media.removeEventListener("change", sync);
  });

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
  const wheelOptions = () => {
    const list: { value: string; label: string }[] = [{ value: "", label: "로컬" }];
    const sel = selected();
    if (sel && !options().some(item => item.value === sel)) {
      list.push({ value: sel, label: `연결 대기 · ${target()?.runtime.slice(0, 8) ?? ""}` });
    }
    for (const item of options()) list.push({ value: item.value, label: item.label });
    return list;
  };
  const displayLabel = () => wheelOptions().find(o => o.value === selected())?.label ?? "로컬";

  function pick(value:string) {
    const choice = options().find(item => item.value === value);
    if (!value) w.setting(props.owner, "execution", undefined);
    else if (choice) {
      rememberRuntime(choice.runtime, choice.host);
      w.setting(props.owner, "execution", { runtime:choice.runtime, workspace:choice.workspace });
    }
  }
  return <div class={css.property}>
    <span class={css.propertyName}>
      <span class={css.titleLine}><b>워커 실행 위치</b></span>
    </span>
    <div class={css.propertyValue}>
      <Show when={compact()} fallback={
        <Dropdown data-dropdown="quiet" class={css.execution} aria-label="워커 실행 위치" disabled={!localDesktop} value={selected()} onChange={e => pick(e.currentTarget.value)}>
          <option value="" selected={!selected()}>로컬</option>
          <Show when={selected() && !options().some(item => item.value === selected())}>
            <option value={selected()} selected disabled>연결 대기 · {target()?.runtime.slice(0, 8)}</option>
          </Show>
          <For each={options()} keyed={item => item.value}>{item =>
            <option value={item().value} selected={selected() === item().value}>{item().label}</option>
          }</For>
        </Dropdown>
      }>
        <WheelPicker
          title="워커 실행 위치"
          loop={false}
          disabled={!localDesktop}
          columns={[{ label: "워커 실행 위치", options: wheelOptions(), value: selected() }]}
          trigger={open => (
            <button type="button" class={css.selectTrigger} aria-label="워커 실행 위치" aria-haspopup="dialog"
              disabled={!localDesktop} onClick={open}>
              <span>{displayLabel()}</span>
              <ChevronDown aria-hidden="true"/>
            </button>
          )}
          confirm={([next]) => { if (next !== undefined && next !== selected()) pick(next); }}
        />
      </Show>
    </div>
  </div>;
}
