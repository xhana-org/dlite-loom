import { createEffect, createSignal } from "solid-js";
import { bake } from "../../../services/bake";
import { idOf } from "../state/graph";
import { work as w } from "../state/workspaceStore";
import * as css from "./SystemPage.css";

/** A system node's document, as seats read it. It is built into the app, so there is nothing to edit. */
export function SystemPage(props: { path: string }) {
  const [text, setText] = createSignal("");
  const request = () => ({ path: props.path, key: w.presetKey(), preset: w.capture() });
  createEffect(request, ({ path, key, preset }, previous) => {
    let gone = false;
    if (previous && (previous.key !== key || previous.path !== path)) setText(() => "");
    bake(key, preset, path).then((baked) => { if (!gone) setText(() => baked.text); },
      () => { if (!gone) setText(() => "문서를 불러올 수 없습니다."); });
    return () => { gone = true; };
  });
  return <div class={css.paper}>
    <div class={css.stack}>
      <div class={css.pageInfo} role="group" aria-label="문서 정보">
        <strong class={css.title}>{idOf(props.path)}</strong>
        <span class={css.hint}>앱에 내장된 시스템 노드입니다. 변조를 막기 위해 고칠 수 없습니다.</span>
      </div>
      <pre class={css.guide}>{text()}</pre>
    </div>
  </div>;
}
