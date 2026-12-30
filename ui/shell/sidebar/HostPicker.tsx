import { createSignal, Show } from "solid-js";
import ChevronDown from "@lucide/solid/icons/chevron-down";
import { activeHost } from "../../services/host";
import { Led } from "../../shared/components/Led";
import { hostFallbackName, hostLabel, readHostAlias, writeHostAlias } from "../../shared/state/hostAlias";
import { openMenu } from "../../shared/interactions/contextMenu";
import { buildHostMenu } from "../../shared/interactions/menus";
import { activeHostLed, openHosts } from "./openHosts";
import * as css from "./HostPicker.css";

export function HostPicker() {
  const [editing, setEditing] = createSignal(false);
  const [draft, setDraft] = createSignal("");
  let inputEl: HTMLInputElement | undefined;

  function beginRename() {
    setDraft(() => readHostAlias(activeHost.id));
    setEditing(() => true);
    queueMicrotask(() => {
      inputEl?.focus();
      inputEl?.select();
    });
  }
  function commitRename() {
    if (!editing()) return;
    writeHostAlias(activeHost.id, draft());
    setEditing(() => false);
  }
  function cancelRename() {
    setEditing(() => false);
  }
  function contextMenu(e: MouseEvent) {
    e.stopPropagation();
    e.preventDefault();
    openMenu(e.clientX, e.clientY, buildHostMenu({
      hasAlias: !!readHostAlias(activeHost.id),
      handlers: {
        rename: beginRename,
        resetAlias: () => writeHostAlias(activeHost.id, ""),
      },
    }));
  }

  return <Show when={editing()} fallback={
    <button type="button" class={css.trigger} onClick={openHosts} onContextMenu={contextMenu} title={hostLabel(activeHost)}>
      <span class={css.led}><Led state={activeHostLed().state} label={activeHostLed().label} /></span>
      <span class={css.name}>{hostLabel(activeHost)}</span>
      <ChevronDown class={css.chevron} aria-hidden="true" />
    </button>
  }>
    <input
      ref={el => { inputEl = el; }}
      type="text"
      class={css.inlineInput}
      value={draft()}
      placeholder={hostFallbackName(activeHost)}
      aria-label="기기 별명"
      onInput={e => setDraft(() => e.currentTarget.value)}
      onBlur={commitRename}
      onKeyDown={e => {
        if (e.key === "Enter") { e.preventDefault(); commitRename(); }
        else if (e.key === "Escape") { e.preventDefault(); cancelRename(); }
      }}
    />
  </Show>;
}
