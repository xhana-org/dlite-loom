import { createEffect, createSignal, Show } from "solid-js";
import { bake, presetPlugins, type PresetPlugin } from "../../../services/bake";
import { hostOf, idOf } from "../state/graph";
import { work as w } from "../state/workspaceStore";
import { pluginsOf } from "../../../shared/state/pins";
import { shownWorkspace } from "../../../shared/state/presets";
import { DocumentPage, MetaField } from "./DocumentPage";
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
  return (
    <DocumentPage
      readPath={props.path}
      info={
        <>
          <MetaField label="플러그인" hint="플러그인 폴더의 사용법을 그대로 읽습니다">
            <span class={css.titleText}>{idOf(props.path)}</span>
          </MetaField>
          <Show when={plugin()?.description?.text}>
            {(desc) => (
              <MetaField label="읽기 기준" hint="plugin.toml에 적힌 에이전트 안내">
                <p class={css.summaryBox}>{desc()}</p>
              </MetaField>
            )}
          </Show>
        </>
      }
    >
      <Show when={problem()} fallback={<pre class={css.guide}>{text()}</pre>}>
        <p class={css.problem} role="status">{problem()}</p>
      </Show>
    </DocumentPage>
  );
}

/** A plugin list: the plugins its role reads in the shown workspace, as they are written into the role's document. */
export function PluginListPage(props: { path: string }) {
  const [text, setText] = createSignal("");
  const host = () => hostOf(w.state.preset, props.path);
  const request = () => ({ path: props.path, key: w.presetKey(), preset: w.capture(), workspace: shownWorkspace()?.id, on: pluginsOf(host() ?? "").join() });
  createEffect(request, ({ path, key, preset, workspace }) => {
    let gone = false;
    bake(key, preset, path, workspace).then((baked) => { if (!gone) setText(() => baked.slots.plugins?.map((item) => item.text).join("\n") ?? ""); },
      () => { if (!gone) setText(() => ""); });
    return () => { gone = true; };
  });
  return (
    <DocumentPage
      readPath={props.path}
      info={
        <MetaField
          label="플러그인 목록"
          hint={host() ? `${idOf(host()!)} 역할의 문서에 자동으로 실리는 플러그인` : "역할 위에 붙이면 그 역할이 고른 플러그인을 씁니다."}
        >
          <span class={css.titleText}>{host() ? `${idOf(host()!)} · plugins` : idOf(props.path)}</span>
        </MetaField>
      }
    >
      <Show when={text()} fallback={<p class={css.hint}>속성에서 플러그인을 고르세요. 이 워크스페이스에 켜진 것만 실립니다.</p>}>
        <pre class={css.guide}>{text()}</pre>
      </Show>
    </DocumentPage>
  );
}
