import { createEffect, createSignal, Show } from "solid-js";
import { presetPlugins, type PresetPlugin } from "../../../services/bake";
import { can } from "../../../services/host";
import { shownWorkspace } from "../../../shared/state/presets";
import { pins, pluginsOf, turnPlugin } from "../../../shared/state/pins";
import { PLUGINS } from "../state/graph";
import { Checks, Note } from "./Checks";
import * as css from "./PluginDocs.css";

const NOTES = { ready: "", review: "실행 확인 필요", broken: "형식 오류" };

/** The plugins the role at `role` works with in the shown workspace: those pinned there for its sessions. A box turns the
 * pin on, where it was last, or off; the preset stays as it is. */
export function PluginDocs(props: { role: string }) {
  const [plugins, setPlugins] = createSignal<PresetPlugin[] | null>(null);
  // The pins are read anew when a plugin was deleted or installed.
  createEffect(() => [props.role, pins()] as const, () => {
    let gone = false;
    presetPlugins().then(list => { if (!gone) setPlugins(() => list); }, () => {});
    return () => { gone = true; };
  });
  const state = (id: string) => plugins()?.find(p => p.name === id)?.state ?? "ready";
  return (
    <Show when={shownWorkspace()}>{workspace =>
      <Show when={plugins()?.length}>
        <div class={css.section}>
          <span class={css.hint}>플러그인 · {workspace().name || "현재 워크스페이스"}</span>
          <Checks label="플러그인" section={PLUGINS} ids={plugins()!.map(p => p.name)} checked={id => pluginsOf(props.role).includes(id)}
            disabled={!can("manage")} onCheck={(id, on) => turnPlugin(props.role, id, on, plugins()?.find(p => p.name === id)?.has_view ?? true)} beside={id => <Note text={NOTES[state(id)]} />} />
        </div>
      </Show>}
    </Show>
  );
}
