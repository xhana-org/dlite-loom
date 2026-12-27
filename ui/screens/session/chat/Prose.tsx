import { createEffect } from "solid-js";
import { enhanceProse } from "./proseRenderers";
import * as css from "./Prose.css";

/** Rendered Markdown (`renderMarkdown`), a reply's or a file's. Source remains visible while `plain`. */
export function Prose(props: { html: string; plain?: boolean; ref?: (el: HTMLDivElement) => void }) {
  let body!: HTMLDivElement;
  createEffect(() => props.plain ? null : props.html, html => {
    if (!html) return;
    let cancelled = false;
    void enhanceProse(body, () => cancelled);
    return () => { cancelled = true; };
  });
  return <div ref={el => { body = el; props.ref?.(el); }} class={css.markdown} innerHTML={props.html} />;
}
