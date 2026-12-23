import { createEffect, createSignal, Show } from "solid-js";
import { bake, loomPlugins, type LoomPlugin } from "../../../services/bake";
import { idOf } from "../state/graph";
import { work as w } from "../state/workspaceStore";
import * as css from "./PluginPage.css";

/** Why seats do not read the plugin. */
const PROBLEMS = {
  missing: "이 컴퓨터에 없는 플러그인이거나 사용법(plugin.loom)이 없습니다. 에이전트에게는 이 항목만 빠집니다.",
  review: "사용법을 승인하지 않아 에이전트에게 보이지 않습니다. 프리뷰에서 이 플러그인을 열어 승인하세요.",
  broken: "사용법(plugin.loom)의 형식이 잘못되어 에이전트에게 보이지 않습니다.",
};

/** A plugin node's document: the guide in its folder, as seats read it. The loom holds none of it to edit. */
export function PluginPage(props: { path: string }) {
  const [plugin, setPlugin] = createSignal<LoomPlugin | null | undefined>();
  const [text, setText] = createSignal("");
  const [failed, setFailed] = createSignal(false);
  createEffect(() => props.path, (path) => {
    let gone = false;
    Promise.all([loomPlugins(), bake(w.presetKey(), w.capture(), path)]).then(([plugins, baked]) => {
      if (gone) return;
      setPlugin(() => plugins.find((p) => p.name === idOf(path)) ?? null);
      setText(() => baked.text);
    }, () => { if (!gone) setFailed(() => true); });
    return () => { gone = true; };
  });
  const problem = () => {
    if (failed()) return "플러그인을 확인할 수 없습니다.";
    const found = plugin();
    if (found === undefined || found?.state === "ready") return "";
    return PROBLEMS[found?.state === "review" || found?.state === "broken" ? found.state : "missing"];
  };
  return <div class={css.paper}>
    <div class={css.stack}>
      <div class={css.pageInfo} role="group" aria-label="문서 정보">
        <strong class={css.title}>{idOf(props.path)}</strong>
        <span class={css.hint}>{plugin()?.description?.text || "플러그인 폴더의 사용법을 그대로 읽습니다"}</span>
      </div>
      <Show when={problem()} fallback={<pre class={css.guide}>{text()}</pre>}>
        <p class={css.problem} role="status">{problem()}</p>
      </Show>
    </div>
  </div>;
}
