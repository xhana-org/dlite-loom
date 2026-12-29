import Box from "@lucide/solid/icons/box";
import FileCode from "@lucide/solid/icons/file-code";
import FileDiff from "@lucide/solid/icons/file-diff";
import FileX from "@lucide/solid/icons/file-x";
import Globe from "@lucide/solid/icons/globe";
import Play from "@lucide/solid/icons/play";
import Puzzle from "@lucide/solid/icons/puzzle";
import ShieldQuestionMark from "@lucide/solid/icons/shield-question-mark";
import Square from "@lucide/solid/icons/square";
import { Match, Show, Switch } from "solid-js";
import { FileIcon } from "../../../shared/components/FileIcon";
import { pluginStateOf, togglePlugin } from "../state/pluginScripts";
import type { PreviewView } from "../state/previewView";
import * as css from "./ViewLabel.css";

export function ViewIcon(props: { view?: PreviewView | null }) {
  const kind = () => !props.view ? "" : props.view.kind === "file" ? props.view.source.kind ?? "text" : props.view.kind;
  return <Switch fallback={<FileCode aria-hidden="true" />}>
    <Match when={kind() === "diff"}><FileDiff aria-hidden="true" /></Match>
    <Match when={kind() === "plugin"}><Puzzle aria-hidden="true" /></Match>
    <Match when={props.view?.kind === "folder"}><FileIcon path={props.view?.kind === "folder" ? (props.view.path ?? "") : ""} folder /></Match>
    <Match when={kind() === "web"}><Globe aria-hidden="true" /></Match>
    <Match when={kind() === "none"}><FileX aria-hidden="true" /></Match>
    <Match when={kind() === "model"}><Box aria-hidden="true" /></Match>
    <Match when={props.view?.kind === "file"}><FileIcon path={props.view?.kind === "file" ? props.view.source.path : ""} /></Match>
  </Switch>;
}

/** The plugin a view shows, when it has scripts to start or stop, or is new to the user. */
export const operable = (view?: PreviewView | null) => {
  if (!view) return null;
  const state = view.kind === "plugin" && view.name ? pluginStateOf(view.name) : undefined;
  return view.kind === "plugin" && state && (!state.known || state.scripts.some(s => s.while !== "call")) ? view.name : null;
};

/** The plugin's button in place of the view's icon: starts its scripts or stops them. For a new one, it tells of it first. */
export function PluginButton(props: { name: string }) {
  const running = () => pluginStateOf(props.name)?.scripts.some(s => s.running) ?? false;
  const fresh = () => pluginStateOf(props.name)?.known === false;
  const label = () => fresh() ? "새 플러그인 확인" : running() ? "스크립트 정지" : "스크립트 실행";
  return <button type="button" class={css.pluginButton} data-plugin-button aria-label={`${props.name} ${label()}`} data-tip={label()}
    data-running={running() ? "" : undefined} onClick={() => togglePlugin(props.name)}>
    <Show when={running()} fallback={fresh() ? <ShieldQuestionMark aria-hidden="true" /> : <Play aria-hidden="true" />}><Square aria-hidden="true" /></Show>
  </button>;
}
