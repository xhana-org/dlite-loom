import { createEffect, Show } from "solid-js";
import type { JSX } from "@solidjs/web";
import { catalog } from "../state/agentRegistry";
import * as css from "./ProviderIcon.css";

/** An agent's icon from the ACP registry, in the colour of the text around it. It is drawn as a mask, so nothing in
 * the SVG runs. With none: `fallback`, else the first letter of its name. */
export function ProviderIcon(props: { provider?: string | null; name?: string | null; class?: string; fallback?: JSX.Element }) {
  const svg = () => catalog()?.icons[props.provider ?? ""];
  const cls = (own: string) => props.class ? `${own} ${props.class}` : own;
  return (
    <Show when={svg()} fallback={props.fallback ??
      <span class={cls(css.letter)} aria-hidden="true">{(props.name || props.provider || "?").slice(0, 1).toUpperCase()}</span>}>
      {markup => <Mask svg={markup()} class={cls(css.icon)} />}
    </Show>
  );
}

function Mask(props: { svg: string; class: string }) {
  let el!: HTMLSpanElement;
  createEffect(() => props.svg, svg => {
    el.style.setProperty(css.maskName, `url("data:image/svg+xml,${encodeURIComponent(svg)}")`);
  });
  return <span ref={el} class={props.class} aria-hidden="true" />;
}
