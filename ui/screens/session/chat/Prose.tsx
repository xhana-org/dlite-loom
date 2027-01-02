import { Portal } from "@solidjs/web";
import { createEffect, createSignal, For, onCleanup } from "solid-js";
import { setting } from "../../../shared/state/settings";
import { CopyIconButton } from "./CopyIconButton";
import { enhanceDiagrams, enhanceProse, hydrateCachedDiagrams, rethemeDiagrams } from "./proseRenderers";
import * as css from "./Prose.css";

const LIVE_DIAGRAM_INTERVAL_MS = 250;

/** Rendered Markdown, a reply's or a file's: whole (`renderMarkdown`), or in blocks (`renderBlocks`) while it grows,
 * where the blocks above the first changed one keep their elements. Source remains visible while `plain`. */
export function Prose(props: { html: string | readonly string[]; plain?: boolean; live?: boolean; ref?: (el: HTMLDivElement) => void }) {
  let body!: HTMLDivElement;
  let liveTimer: ReturnType<typeof setTimeout> | undefined;
  let liveCancel: (() => void) | undefined;
  let lastLiveRun = 0;

  const stopLive = () => {
    clearTimeout(liveTimer);
    liveTimer = undefined;
    liveCancel?.();
    liveCancel = undefined;
  };
  onCleanup(stopLive);

  // The code blocks shown, each given a copy button of its own.
  const [codeBlocks, setCodeBlocks] = createSignal<HTMLPreElement[]>([]);
  let shown: readonly string[] = [];
  let nodes: ChildNode[][] = [];
  // Ahead of the effect below, which looks for diagrams in what this one put in.
  createEffect(() => props.html, html => {
    if (typeof html === "string") {
      shown = [];
      nodes = [];
      setCodeBlocks(() => [...body.querySelectorAll("pre")]);
      return;
    }
    let same = 0;
    while (same < html.length && same < shown.length && html[same] === shown[same]) same++;
    for (const node of nodes.splice(same).flat()) node.remove();
    for (const block of html.slice(same)) {
      const template = document.createElement("template");
      template.innerHTML = block;
      nodes.push([...template.content.childNodes]);
      body.append(template.content);
    }
    shown = html;
    setCodeBlocks(() => [...body.querySelectorAll("pre")]);
  });

  createEffect(() => [props.plain, props.live, props.html] as const, ([plain, live, html]) => {
    if (plain || !html) { stopLive(); return; }
    if (!live) {
      stopLive();
      let cancelled = false;
      const cleanups: (() => void)[] = [];
      void enhanceProse(body, () => cancelled, fn => cleanups.push(fn));
      return () => {
        cancelled = true;
        for (const fn of cleanups) fn();
        cleanups.length = 0;
      };
    }
    const hasPending = hydrateCachedDiagrams(body);
    if (!hasPending || liveTimer !== undefined) return;
    const wait = Math.max(0, LIVE_DIAGRAM_INTERVAL_MS - (performance.now() - lastLiveRun));
    liveTimer = setTimeout(() => {
      liveTimer = undefined;
      lastLiveRun = performance.now();
      liveCancel?.();
      let cancelled = false;
      liveCancel = () => { cancelled = true; };
      void enhanceDiagrams(body, () => cancelled);
    }, wait);
  });

  const copyCode = async (pre: HTMLPreElement) => {
    const code = pre.querySelector<HTMLElement>(":scope > code");
    const text = code ? code.dataset.diagramSource ?? code.dataset.source ?? code.textContent ?? "" : "";
    if (!text) return false;
    await navigator.clipboard.writeText(text);
  };

  let mounted = false;
  createEffect(() => [setting("appearance.theme"), setting("appearance.highContrast"), setting("appearance.textSize")] as const, () => {
    if (!mounted) { mounted = true; return; }
    if (props.plain) return;
    let cancelled = false;
    void rethemeDiagrams(body, () => cancelled);
    return () => { cancelled = true; };
  });

  return <>
    <div ref={el => { body = el; props.ref?.(el); }} class={css.markdown} innerHTML={typeof props.html === "string" ? props.html : ""} />
    <For each={codeBlocks()}>{pre =>
      <Portal mount={pre}>
        <span class={css.codeCopy}><CopyIconButton label="코드 복사" onCopy={() => copyCode(pre)} /></span>
      </Portal>}
    </For>
  </>;
}
