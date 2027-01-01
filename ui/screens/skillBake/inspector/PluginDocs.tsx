import { createEffect, createSignal, Show } from "solid-js";
import { presetPlugins, type PresetPlugin } from "../../../services/bake";
import { can } from "../../../services/host";
import { pins } from "../../../shared/state/pins";
import { PLUGINS } from "../state/graph";
import { work as w } from "../state/workspaceStore";
import { Checks, Note } from "./Checks";
import * as css from "./PluginDocs.css";

/** The plugins the list may name: those on this computer, and those it names that are not.
 * Toggling a plugin edits only this role's preset plugin list — screen pins are managed separately. */
export function PluginDocs() {
  const [plugins, setPlugins] = createSignal<PresetPlugin[] | null>(null);
  // Refresh the list when plugins are installed or removed.
  createEffect(() => pins(), () => {
    let gone = false;
    presetPlugins().then(list => { if (!gone) setPlugins(() => list); }, () => {});
    return () => { gone = true; };
  });
  const listed = (): readonly string[] => w.node?.kind === "Plugin" ? w.node.list.plugins : [];
  const found = (id: string) => plugins()?.find(p => p.name === id);
  const ids = () => [...new Set([...(plugins() ?? []).map(p => p.name), ...listed()])];
  function note(id: string) {
    const plugin = found(id);
    if (!plugin) return "미설치";
    if (plugin.state !== "ready") return plugin.state === "review" ? "실행 확인 필요" : "형식 오류";
    return "";
  }
  return (
    <Show when={plugins()}>
      <div class={css.section}>
        <Show when={ids().length} fallback={<span class={css.hint}>에이전트용 플러그인이 없습니다.</span>}>
          <Checks label="플러그인" section={PLUGINS} ids={ids()} checked={id => listed().includes(id)}
            disabled={!can("manage")} onCheck={(id, on) => w.togglePlugin(id, on)} beside={id => <Note text={note(id)} />} />
        </Show>
      </div>
    </Show>
  );
}
