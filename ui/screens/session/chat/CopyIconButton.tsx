import Check from "@lucide/solid/icons/check";
import Copy from "@lucide/solid/icons/copy";
import { createSignal, For, onCleanup, Show } from "solid-js";
import * as css from "./CopyIconButton.css";

const COPIED_LETTERS = Array.from("Copied");

/** Minimal icon-only copy button shared by user prompts, agent turn footers and code blocks. */
export function CopyIconButton(props: {
  onCopy: () => Promise<boolean | void> | boolean | void;
  label: string;
  inverted?: boolean;
  disabled?: boolean;
}) {
  const [copied, setCopied] = createSignal(false);
  let timer: number | undefined;
  onCleanup(() => { if (timer != null) window.clearTimeout(timer); });

  async function handleClick(e: MouseEvent) {
    e.stopPropagation();
    if (props.disabled) return;
    try {
      const result = await props.onCopy();
      if (result === false) return;
      setCopied(() => true);
      if (timer != null) window.clearTimeout(timer);
      timer = window.setTimeout(() => setCopied(() => false), 1400);
    } catch {}
  }

  return <button
    type="button"
    class={css.iconAction}
    data-inverted={props.inverted ? "yes" : undefined}
    data-copied={copied() ? "yes" : undefined}
    data-tip={copied() ? "복사됨" : props.label}
    aria-label={props.label}
    disabled={props.disabled}
    onClick={handleClick}
  >
    <Show when={copied()} fallback={<Copy aria-hidden="true" />}>
      <>
        <Check aria-hidden="true" />
        <span class={css.copiedWave} aria-hidden="true">
          <For each={COPIED_LETTERS} keyed={false}>{ch =>
            <span class={css.copiedChar}>{ch()}</span>}
          </For>
        </span>
      </>
    </Show>
  </button>;
}
