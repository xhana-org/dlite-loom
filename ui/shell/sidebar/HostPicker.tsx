import { createSignal, For, Show } from "solid-js";
import ChevronDown from "@lucide/solid/icons/chevron-down";
import { activeHost } from "../../services/host";
import { hostFallbackName, hostLabel, readHostAlias, writeHostAlias } from "../../shared/state/hostAlias";
import { directory, observeDirectory, type HostSummary } from "../../shared/state/hostDirectory";
import { openHost, exitFailed } from "../../shared/state/hostNavigation";
import { openMenu } from "../../shared/interactions/contextMenu";
import { buildHostMenu } from "../../shared/interactions/menus";
import { LinkPaste } from "../../screens/devicePairing/EasyLink";
import { workspaceName, terminalName } from "./workspaces";
import * as css from "./HostPicker.css";

const states = { open:"연결됨", offline:"오프라인", revoked:"해제됨", pairing:"등록 대기", connecting:"연결 중", outdated:"버전 확인", elsewhere:"다른 창에서 사용 중" };
let picker: HTMLDialogElement;
let release: (() => void) | undefined;

function browse() {
  release ??= observeDirectory();
  picker.showModal();
}

function close() {
  release?.();
  release = undefined;
}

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
    <button type="button" class={css.trigger} onClick={browse} onContextMenu={contextMenu} title={hostLabel(activeHost)}>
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

export function HostDialog() {
  return <dialog onClose={close} ref={el => { picker = el; }} class={css.hosts} aria-label="연결된 기기">
    <form method="dialog"><button>닫기</button></form>
    <section>
      <div class={css.aliasRow}>
        <input
          class={css.aliasInput}
          type="text"
          value={readHostAlias(activeHost.id)}
          placeholder={hostFallbackName(activeHost)}
          aria-label="현재 기기 별명"
          onInput={e => writeHostAlias(activeHost.id, e.currentTarget.value)}
        />
        <span class={css.badge}>현재 기기</span>
      </div>
    </section>
    <For each={directory()} keyed={row => row.host.id}>{row => <HostGroup summary={row()}/>}</For>
    <Show when={exitFailed()}><p role="alert">변경 사항을 저장할 수 없어 전환을 중단했습니다.</p></Show>
    <h3>Easy Connect</h3>
    <LinkPaste/>
  </dialog>;
}

function HostGroup(props:{ summary:HostSummary }) {
  const { host, layout } = props.summary;
  const status = () => host.hostStatus().link;
  return <section>
    <button onClick={() => void openHost(host.id)}>{hostLabel(host)} · {states[status()]}</button>
    <Show when={status() === "open"}>
      <For each={layout()?.workspaces ?? []} keyed={w => w.id}>{w => <>
        <h3>{workspaceName(w())}</h3>
        <For each={w().tabs} keyed={t => t.id}>{t => {
          const identity = () => props.summary.identity(t().id);
          const now = () => props.summary.activity(t().id);
          return <button onClick={() => void openHost(host.id, t().id)}>
            {now()?.waiting ? "승인 대기 · " : now()?.busy ? "진행 중 · " : ""}
            {t().kind === "terminal" ? terminalName(t()) : identity()?.title || identity()?.agent || "에이전트"}
          </button>;
        }}</For>
      </>}</For>
    </Show>
  </section>;
}
