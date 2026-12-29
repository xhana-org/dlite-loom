import { createEffect, createSignal, Show } from "solid-js";
import { presetPlugins, type PresetPlugin } from "../../../services/bake";
import { can } from "../../../services/host";
import { shownWorkspace } from "../../../shared/state/presets";
import { pins, pluginsOf, turnPlugin } from "../../../shared/state/pins";
import { hostOf, PLUGINS } from "../state/graph";
import { work as w } from "../state/workspaceStore";
import { Checks, Note } from "./Checks";
import * as css from "./PluginDocs.css";

/** The plugins the list may name: those on this computer, and those it names that are not. A box puts one on the list; one
 * that is on nowhere for the role is also turned on in the shown workspace, where it was last. Taken off the list, it stays on
 * screen and the role's agents read it no more. */
export function PluginDocs() {
  const [plugins, setPlugins] = createSignal<PresetPlugin[] | null>(null);
  // The pins are read anew when a plugin was deleted or installed.
  createEffect(() => pins(), () => {
    let gone = false;
    presetPlugins().then(list => { if (!gone) setPlugins(() => list); }, () => {});
    return () => { gone = true; };
  });
  const listed = (): readonly string[] => w.node?.kind === "Plugin" ? w.node.list.plugins : [];
  const role = () => w.node && hostOf(w.state.preset, w.node.path);
  const found = (id: string) => plugins()?.find(p => p.name === id);
  const ids = () => [...new Set([...(plugins() ?? []).map(p => p.name), ...listed()])];
  function note(id: string) {
    const plugin = found(id);
    if (!plugin) return "미설치";
    if (plugin.state !== "ready") return plugin.state === "review" ? "실행 확인 필요" : "형식 오류";
    return listed().includes(id) && role() && shownWorkspace() && !pluginsOf(role()!).includes(id) ? "꺼짐" : "";
  }
  function check(id: string, on: boolean) {
    w.togglePlugin(id, on);
    const host = role(), plugin = found(id);
    if (on && host && plugin && !pluginsOf(host).includes(id)) turnPlugin(host, id, true, plugin.has_view);
  }
  return (
    <Show when={plugins()}>
      <div class={css.section}>
        <Show when={ids().length} fallback={<span class={css.hint}>에이전트용 플러그인이 없습니다.</span>}>
          <Checks label="플러그인" section={PLUGINS} ids={ids()} checked={id => listed().includes(id)}
            disabled={!can("manage")} onCheck={check} beside={id => <Note text={note(id)} />} />
        </Show>
      </div>
    </Show>
  );
}
