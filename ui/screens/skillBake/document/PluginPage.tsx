import { createEffect, createSignal, Show } from "solid-js";
import { bake, presetPlugins, type PresetPlugin } from "../../../services/bake";
import { idOf } from "../state/graph";
import { work as w } from "../state/workspaceStore";
import * as css from "./PluginPage.css";

/** Why seats do not read the plugin. */
const PROBLEMS = {
  missing: "에이전트용 사용법(plugin.toml의 description)이 없는 플러그인입니다.",
  review: "새 플러그인이라 아직 에이전트에게 보이지 않습니다. 프리뷰에서 이 플러그인을 열어 실행하세요.",
  broken: "plugin.toml의 형식이 잘못되어 에이전트에게 보이지 않습니다.",
};

/** A plugin's document: the guide in its folder, as seats read it. The preset holds none of it to edit. */
export function PluginPage(props: { path: string }) {
  const [plugin, setPlugin] = createSignal<PresetPlugin | null | undefined>();
  const [text, setText] = createSignal("");
  const [failed, setFailed] = createSignal(false);
  const request = () => ({ path: props.path, key: w.presetKey(), preset: w.capture() });
  createEffect(request, ({ path, key, preset }, previous) => {
    let gone = false;
    if (previous && (previous.key !== key || previous.path !== path)) {
      setPlugin(() => undefined);
      setText(() => "");
      setFailed(() => false);
    }
    Promise.all([presetPlugins(), bake(key, preset, path)]).then(([plugins, baked]) => {
      if (gone) return;
      setFailed(() => false);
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
