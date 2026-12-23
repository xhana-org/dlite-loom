import Box from "@lucide/solid/icons/box";
import FileCode from "@lucide/solid/icons/file-code";
import FileDiff from "@lucide/solid/icons/file-diff";
import FileText from "@lucide/solid/icons/file-text";
import FileX from "@lucide/solid/icons/file-x";
import FolderIcon from "@lucide/solid/icons/folder";
import Globe from "@lucide/solid/icons/globe";
import ImageIcon from "@lucide/solid/icons/image";
import Play from "@lucide/solid/icons/play";
import Puzzle from "@lucide/solid/icons/puzzle";
import ShieldQuestionMark from "@lucide/solid/icons/shield-question-mark";
import Square from "@lucide/solid/icons/square";
import TableIcon from "@lucide/solid/icons/table";
import { Match, Show, Switch } from "solid-js";
import { collectorOf, toggleCollector } from "../state/pluginCollectors";
import type { PreviewView } from "../state/previewView";
import * as css from "./ViewLabel.css";

export function ViewIcon(props: { view: PreviewView }) {
  const kind = () => props.view.kind === "file" ? props.view.source.kind ?? "text" : props.view.kind;
  return <Switch fallback={<FileCode aria-hidden="true" />}>
    <Match when={kind() === "diff"}><FileDiff aria-hidden="true" /></Match>
    <Match when={kind() === "plugin"}><Puzzle aria-hidden="true" /></Match>
    <Match when={kind() === "folder"}><FolderIcon aria-hidden="true" /></Match>
    <Match when={kind() === "blank" || kind() === "web"}><Globe aria-hidden="true" /></Match>
    <Match when={kind() === "none"}><FileX aria-hidden="true" /></Match>
    <Match when={kind() === "image"}><ImageIcon aria-hidden="true" /></Match>
    <Match when={kind() === "model"}><Box aria-hidden="true" /></Match>
    <Match when={kind() === "spreadsheet"}><TableIcon aria-hidden="true" /></Match>
    <Match when={kind() === "pdf"}><FileText aria-hidden="true" /></Match>
  </Switch>;
}

/** The plugin a view shows, when it has a collector to run or words for agents to approve. */
export const collecting = (view: PreviewView) => {
  const state = view.kind === "plugin" && view.name ? collectorOf(view.name) : undefined;
  return view.kind === "plugin" && state && state.kind !== "static" ? view.name : null;
};

/** The plugin's collector in place of the view's icon: runs it, or stops it. With only words for agents
 * to approve, it asks about them. */
export function CollectorButton(props: { name: string }) {
  const running = () => collectorOf(props.name)?.kind === "running";
  const asks = () => {
    const state = collectorOf(props.name);
    return state?.kind === "review" && !state.runs;
  };
  const label = () => running() ? "스크립트 정지" : asks() ? "사용법 확인" : "스크립트 실행";
  return <button type="button" class={css.collector} data-collector aria-label={`${props.name} ${label()}`} data-tip={label()}
    data-running={running() ? "" : undefined} onClick={() => toggleCollector(props.name)}>
    <Show when={running()} fallback={asks() ? <ShieldQuestionMark aria-hidden="true" /> : <Play aria-hidden="true" />}><Square aria-hidden="true" /></Show>
  </button>;
}
