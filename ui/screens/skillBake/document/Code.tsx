import { createEffect, onSettled, Show } from "solid-js";
import { highlightLines, type SyntaxSpan } from "../../../shared/codeHighlight";
import { paintSyntaxBlock } from "../../../shared/syntaxHighlightDom";
import * as css from "./Code.css";

/** Colors catch up with typing after this long; until then the last ones stay on the new text. */
const COLOR_MS = 120;

export function Code(props: {
  text: string;
  yaml?: boolean;
  readOnly: boolean;
  onEdit?: (text: string) => void;
}) {
  let mirror!: HTMLPreElement;
  let spans: readonly (readonly SyntaxSpan[])[] = [];
  let unpaint: (() => void) | undefined;
  let asked = 0;
  const paint = (text: string) => {
    unpaint?.();
    unpaint = paintSyntaxBlock(mirror, text, spans);
  };
  createEffect(() => [props.text, props.yaml ? "yaml" : "markdown"] as const, ([text, lang]) => {
    paint(text);
    const mine = ++asked;
    const timer = window.setTimeout(() => void highlightLines(text, lang).then(next => {
      if (mine !== asked) return;
      spans = next ?? [];
      paint(text);
    }), COLOR_MS);
    return () => clearTimeout(timer);
  });
  onSettled(() => () => unpaint?.());
  return (
    <div class={css.frame}>
      <pre
        class={css.code}
        ref={(node) => { mirror = node; }}
        aria-hidden={!props.readOnly ? "true" : "false"}
      />
      <Show when={!props.readOnly}>
        <textarea
          aria-label="문서 본문"
          class={css.input}
          spellcheck={false}
          wrap="off"
          value={props.text}
          ref={(el) => {
            el.addEventListener("scroll", () =>
              mirror?.scrollTo(el.scrollLeft, el.scrollTop),
            );
          }}
          onInput={(e) => props.onEdit?.(e.currentTarget.value)}
        />
      </Show>
    </div>
  );
}
