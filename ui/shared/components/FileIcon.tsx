import { createEffect, Show } from "solid-js";
import { loadedFileIconHref, requestFileIcon, resolveCatalogIconId } from "../icons/fileIconCatalog";
import { resolveFileIcon } from "../state/fileIcons";
import * as css from "./FileIcon.css";

/** Renders a file or folder icon lazily from the drop-in SVG sprite, reacting to `appearance.fileIcons` policy rules. */
export function FileIcon(props: {
  path?: string;
  /** Direct catalog icon id (bypasses path rule resolution, used by the icon picker grid). */
  iconId?: string;
  folder?: boolean;
  open?: boolean;
  class?: string;
}) {
  const catalogId = () => {
    const raw = props.iconId ?? resolveFileIcon(props.path ?? "", !!props.folder, !!props.open);
    return resolveCatalogIconId(raw, props.folder, props.open);
  };

  createEffect(catalogId, id => {
    requestFileIcon(id);
  });

  const href = () => loadedFileIconHref(catalogId());

  return (
    <svg class={props.class ? `${css.icon} ${props.class}` : css.icon} viewBox="0 0 16 16" aria-hidden="true">
      <Show when={href()}>{h => <use href={h()} />}</Show>
    </svg>
  );
}
