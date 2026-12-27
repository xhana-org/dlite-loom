import X from "@lucide/solid/icons/x";
import { createEffect, createSignal, onCleanup, Show } from "solid-js";
import {
  clearNotice,
  NOTICE_SLOTS,
  noticeFor,
  pauseNotice,
  type NoticeSlot as SlotName,
} from "../interactions/notices";
import * as css from "./NoticeSlot.css";

/** Renders the active notice for a declared slot (floating chip or section-inline bar). */
export function NoticeSlot(props: { slot: SlotName; scope?: string }) {
  const entry = () => noticeFor(props.slot, props.scope);
  const mode = () => NOTICE_SLOTS[props.slot].mode;
  const [expanded, setExpanded] = createSignal(false);
  const [copied, setCopied] = createSignal(false);
  let copyTimer: ReturnType<typeof setTimeout> | undefined;

  function clearCopyTimer() {
    if (copyTimer !== undefined) {
      clearTimeout(copyTimer);
      copyTimer = undefined;
    }
  }
  onCleanup(clearCopyTimer);

  // Reset expansion whenever a different notice lands in this slot.
  createEffect(
    () => {
      const cur = entry();
      return cur ? `${cur.id}:${cur.summary}:${cur.detail ?? ""}` : "";
    },
    () => {
      setExpanded(() => false);
      setCopied(() => false);
      clearCopyTimer();
    },
  );

  function toggleDetail() {
    const next = !expanded();
    setExpanded(() => next);
    pauseNotice(props.slot, props.scope, next);
  }

  function copyDetail() {
    const text = entry()?.detail;
    if (!text) return;
    void navigator.clipboard?.writeText(text).then(() => {
      setCopied(() => true);
      clearCopyTimer();
      copyTimer = setTimeout(() => {
        copyTimer = undefined;
        setCopied(() => false);
      }, 1500);
    }).catch(() => {});
  }

  return (
    <Show when={entry()}>
      {item => (
        <div
          class={css.root}
          data-mode={mode()}
          data-tone={item().tone}
          role={item().tone === "error" ? "alert" : "status"}
        >
          <div class={css.row}>
            <span class={css.summary}>{item().summary}</span>
            <Show when={item().detail}>
              <button
                type="button"
                class={css.detailToggle}
                aria-expanded={expanded() ? "true" : "false"}
                onClick={toggleDetail}
              >
                {expanded() ? "접기" : "자세히"}
              </button>
              <Show when={expanded()}>
                <button
                  type="button"
                  class={css.detailToggle}
                  onClick={copyDetail}
                >
                  {copied() ? "복사됨" : "복사"}
                </button>
              </Show>
            </Show>
            <Show when={item().action}>
              {act => (
                <button
                  type="button"
                  class={css.action}
                  disabled={act().disabled}
                  onClick={() => act().run()}
                >
                  {act().label}
                </button>
              )}
            </Show>
            <Show when={item().dismissible}>
              <button
                type="button"
                class={css.dismiss}
                aria-label="알림 닫기"
                onClick={() => clearNotice(props.slot, props.scope, item().id)}
              >
                <X />
              </button>
            </Show>
          </div>
          <Show when={expanded() && item().detail}>
            <div class={css.detail}>{item().detail}</div>
          </Show>
        </div>
      )}
    </Show>
  );
}
