import { Show } from "solid-js";
import type { InlineSuggestion } from "../interactions/inlineComplete";
import * as css from "./InlineGhost.css";

/** Renders an inline ghost completion aligned with a sibling input/textarea in the same grid cell. */
export function InlineGhost(props: {
  suggestion: InlineSuggestion | null;
  onAccept: () => void;
  class?: string;
  ref?: (el: HTMLDivElement) => void;
}) {
  return (
    <Show when={props.suggestion}>{hit => (
      <div ref={props.ref} class={props.class ? `${css.ghost} ${props.class}` : css.ghost} aria-hidden="true">
        <span class={css.typed}>{hit().typed}</span>
        <Show when={hit().completion}>
          <span class={css.suffix} onPointerDown={e => { e.preventDefault(); props.onAccept(); }}>
            {hit().completion}
          </span>
        </Show>
        <Show when={hit().hint}>
          <span class={css.hint}>
            {hit().typed.endsWith(" ") ? hit().hint : ` ${hit().hint}`}
          </span>
        </Show>
      </div>
    )}</Show>
  );
}
