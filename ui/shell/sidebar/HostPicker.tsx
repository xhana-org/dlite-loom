import { For, Show } from "solid-js";
import { activeHost, type Host } from "../../services/host";
import { desktop } from "../../services/native";
import { directory, observeDirectory, type HostSummary } from "../../shared/state/hostDirectory";
import { openHost, exitFailed } from "../../shared/state/hostNavigation";
import { LinkPaste } from "../../screens/devicePairing/EasyLink";
import { workspaceName, terminalName } from "./workspaces";
import * as css from "./HostPicker.css";

const label = (host:Host) => host.viaEasy ? host.id.slice(0, 10) : desktop ? "이 컴퓨터" : location.hostname;
const states = { open:"연결됨", offline:"오프라인", revoked:"해제됨", pairing:"등록 대기", connecting:"연결 중", outdated:"버전 확인" };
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
  return <button type="button" onClick={browse}>
    {activeHost.viaEasy ? label(activeHost) : "Workspace"} ▾
  </button>;
}

export function HostDialog() {
  return <dialog onClose={close} ref={el => { picker = el; }} class={css.hosts} aria-label="연결된 기기">
    <form method="dialog"><button>닫기</button></form>
    <section>{label(activeHost)} · 현재 기기</section>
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
    <button onClick={() => void openHost(host.id)}>{label(host)} · {states[status()]}</button>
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
