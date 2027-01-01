import { createEffect, createMemo, createUniqueId, Show } from "solid-js";
import type { JSX } from "@solidjs/web";
import { providerIconSvg } from "../icons/providers";
import { catalog } from "../state/agentRegistry";
import * as css from "./ProviderIcon.css";

/** Scopes internal SVG ids (gradients/masks) per mounted instance and strips <title> tooltips. */
function prepareSvg(raw: string, uid: string): string {
  const withoutTitle = raw.replace(/<title>[\s\S]*?<\/title>/g, "");
  const ids = [...withoutTitle.matchAll(/\bid="([^"]+)"/g)].map(m => m[1]!);
  if (!ids.length) return withoutTitle;
  const suffix = `-${uid.replace(/[^a-zA-Z0-9_-]/g, "")}`;
  let out = withoutTitle;
  for (const id of new Set(ids)) {
    const escaped = id.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
    const next = id + suffix;
    out = out
      .replace(new RegExp(`\\bid="${escaped}"`, "g"), `id="${next}"`)
      .replace(new RegExp(`url\\(#${escaped}\\)`, "g"), `url(#${next})`)
      .replace(new RegExp(`((?:xlink:)?href)="#${escaped}"`, "g"), `$1="#${next}"`);
  }
  return out;
}

/** Prefers bundled Lobe Icons SVGs when available; falls back to the ACP registry mask icon, then `fallback` or an initial letter. */
export function ProviderIcon(props: { provider?: string | null; name?: string | null; class?: string; fallback?: JSX.Element }) {
  const uid = createUniqueId();
  const bundled = createMemo(() => {
    const raw = providerIconSvg(props.provider, props.name);
    return raw ? prepareSvg(raw, uid) : undefined;
  });
  const registrySvg = () => catalog()?.icons[props.provider ?? ""];
  const cls = (own: string) => props.class ? `${own} ${props.class}` : own;
  return (
    <Show when={bundled()} fallback={
      <Show when={registrySvg()} fallback={props.fallback ??
        <span class={cls(css.letter)} aria-hidden="true">{(props.name || props.provider || "?").slice(0, 1).toUpperCase()}</span>}>
        {markup => <Mask svg={markup()} class={cls(css.icon)} />}
      </Show>
    }>
      {svg => <span class={cls(css.svgIcon)} aria-hidden="true" innerHTML={svg()} />}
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
