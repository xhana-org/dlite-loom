import { createMemo, createUniqueId, Show } from "solid-js";
import type { JSX } from "@solidjs/web";
import { providerIconSvg } from "../icons/providers";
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

export function ProviderIcon(props: { provider?: string | null; name?: string | null; class?: string; fallback?: JSX.Element }) {
  const uid = createUniqueId();
  const markup = createMemo(() => {
    const raw = providerIconSvg(props.provider, props.name);
    return raw ? prepareSvg(raw, uid) : undefined;
  });
  return (
    <Show when={markup()} fallback={props.fallback}>
      {svg => (
        <span
          class={props.class ? `${css.icon} ${props.class}` : css.icon}
          aria-hidden="true"
          innerHTML={svg()}
        />
      )}
    </Show>
  );
}
