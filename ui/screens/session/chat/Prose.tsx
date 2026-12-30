import { createEffect, onCleanup } from "solid-js";
import { setting } from "../../../shared/state/settings";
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

  let shown: readonly string[] = [];
  let nodes: ChildNode[][] = [];
  // Ahead of the effect below, which looks for diagrams in what this one put in.
  createEffect(() => props.html, html => {
    if (typeof html === "string") {
      shown = [];
      nodes = [];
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

  let mounted = false;
  createEffect(() => [setting("appearance.theme"), setting("appearance.highContrast"), setting("appearance.textSize")] as const, () => {
    if (!mounted) { mounted = true; return; }
    if (props.plain) return;
    let cancelled = false;
    void rethemeDiagrams(body, () => cancelled);
    return () => { cancelled = true; };
  });

  return <div ref={el => { body = el; props.ref?.(el); }} class={css.markdown} innerHTML={typeof props.html === "string" ? props.html : ""} />;
}
