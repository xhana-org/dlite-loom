import { createMemo, For, Loading, Show } from "solid-js";
import { createHighlighterCore } from "shiki/core";
import { createJavaScriptRegexEngine } from "shiki/engine/javascript";
import yaml from "shiki/langs/yaml.mjs";
import markdown from "shiki/langs/markdown.mjs";
import dark from "shiki/themes/github-dark.mjs";
import * as css from "./Document.css";

const ready = createHighlighterCore({
  langs: [markdown, yaml],
  themes: [dark],
  engine: createJavaScriptRegexEngine(),
});

export function Code(props: {
  text: string;
  yaml?: boolean;
  readOnly: boolean;
  onEdit?: (text: string) => void;
}) {
  let mirror: HTMLPreElement | undefined;
  const engine = createMemo(() => ready, { name: "Code.engine" });
  const tokens = createMemo(
    () =>
      engine().codeToTokens(props.text, {
        lang: props.yaml ? "yaml" : "markdown",
        theme: "github-dark",
      }).tokens,
    { name: "Code.tokens" },
  );
  return (
    <Loading fallback={<div>강조 준비 중…</div>}>
      <div class={css.frame}>
        <pre
          class={css.code}
          ref={mirror}
          aria-hidden={!props.readOnly ? "true" : "false"}
        >
          <For each={tokens()}>
            {(line, index) => (
              <>
                {index() > 0 ? "\n" : ""}

                <For each={line}>
                  {(token) => (
                    <span data-color={token.color}>{token.content}</span>
                  )}
                </For>
              </>
            )}
          </For>
        </pre>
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
    </Loading>
  );
}
