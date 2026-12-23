import X from "@lucide/solid/icons/x";
import { createEffect, createSignal, For, onSettled, Show } from "solid-js";
import { NODE_KINDS } from "../../../shared/nodeKinds";
import { loomPlugins, type Kind, type LoomPlugin } from "../../../services/bake";
import * as css from "./AddNodeDialog.css";

const NOTES = { ready: "", review: "승인 필요", broken: "형식 오류" };

/** 사용법이 있는 플러그인 목록. 승인 전이어도 연결은 되고, 승인하면 에이전트에게 보인다. */
function Plugins(props: { pick: (name: string) => void }) {
  const [plugins, setPlugins] = createSignal<LoomPlugin[] | null>(null);
  const [failed, setFailed] = createSignal(false);
  createEffect(() => null, () => {
    let gone = false;
    loomPlugins().then(list => { if (!gone) setPlugins(() => list); }, () => { if (!gone) setFailed(() => true); });
    return () => { gone = true; };
  });
  return <div class={css.list}>
    <Show when={plugins()} fallback={<span class={css.note}>{failed() ? "플러그인을 불러올 수 없습니다." : "불러오는 중…"}</span>}>{list =>
      <For each={list()} fallback={<span class={css.note}>사용법(plugin.loom)이 있는 플러그인이 없습니다.</span>}>{plugin =>
        <button class={css.plugin} disabled={plugin.state === "broken"} onClick={() => props.pick(plugin.name)}>
          <strong>{plugin.name}</strong>
          <span class={css.note}>{[NOTES[plugin.state], plugin.description.text].filter(Boolean).join(" · ")}</span>
        </button>}
      </For>}
    </Show>
  </div>;
}

/** 툴바 '노드 추가'의 고르기 창 — 종류 하나를 누르면 추가하고 닫힌다. 플러그인은 어느 것인지 이어서 고른다. */
export function AddNodeDialog(props: {
  kinds: readonly Kind[];
  step: "kind" | "plugin";
  add: (kind: Kind) => void;
  addPlugin: (name: string) => void;
  close: () => void;
}) {
  let panel: HTMLDialogElement | undefined;
  onSettled(() => {
    const element = panel;
    if (!element) return;
    const cancel = (event: Event) => { event.preventDefault(); props.close(); };
    element.addEventListener("cancel", cancel);
    element.showModal();
    return () => { element.removeEventListener("cancel", cancel); element.close(); };
  });
  return (
    <dialog class={css.panel} aria-labelledby="add-node-title" ref={panel}
      onClick={e => { if (e.target === e.currentTarget) props.close(); }}>
      <div class={css.header}>
        <strong id="add-node-title">{props.step === "plugin" ? "플러그인 추가" : "노드 추가"}</strong>
        <button class={css.close} aria-label="닫기" onClick={() => props.close()}><X /></button>
      </div>
      <Show when={props.step === "kind"} fallback={<Plugins pick={name => { props.close(); props.addPlugin(name); }} />}>
        <div class={css.grid}>
          <For each={props.kinds}>
            {kind => {
              const { icon: Icon, label, tone } = NODE_KINDS[kind];
              return (
                <button class={css.tile({ tone })} onClick={() => { props.close(); props.add(kind); }}>
                  <span class={css.badge}><Icon /></span>
                  <span class={css.label}>{label}</span>
                </button>
              );
            }}
          </For>
        </div>
      </Show>
    </dialog>
  );
}
