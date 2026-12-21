import type { JSX } from "@solidjs/web";
import Check from "@lucide/solid/icons/check";
import { Show } from "solid-js";
import * as css from "./Sheet.css";

/** The class of a choice line in a sheet (a label, an optional detail in `small`, a check when picked). */
export const option = css.option;

/** The header's accent button: what confirming does, its icon (a check by default). */
export type SheetConfirm = { label: string; icon?: JSX.Element; disabled?: boolean; run: () => void };

/**
 * The shared glass sheet (wheel pickers, permission requests, questions), opened with the
 * dialog's own `showModal()`. Esc and a press outside go to `dismiss` (default: close).
 */
export function Sheet(props: {
  ref: (dialog: HTMLDialogElement) => void;
  title: string;
  icon?: JSX.Element;
  /** A quiet word after the title (a step count, a kind). */
  aside?: string;
  /** Who asks, when it is not the tab's own agent (a worker seat's label), marked after the title. */
  by?: string;
  /** Quiet round buttons before the confirm. */
  actions?: JSX.Element;
  confirm?: SheetConfirm;
  wide?: boolean;
  dismiss?: () => void;
  onKeyDown?: (e: KeyboardEvent) => void;
  children: JSX.Element;
}) {
  let dialog!: HTMLDialogElement;
  const dismiss = () => props.dismiss ? props.dismiss() : dialog.close();
  return <dialog ref={el => { dialog = el; props.ref(el); }} class={props.wide ? `${css.sheet} ${css.wide}` : css.sheet}
    aria-label={props.title}
    onCancel={e => { e.preventDefault(); dismiss(); }}
    onKeyDown={e => props.onKeyDown?.(e)}
    onClick={e => {
      if (e.target !== dialog) return;
      const r = dialog.getBoundingClientRect();
      if (e.clientX < r.left || e.clientX > r.right || e.clientY < r.top || e.clientY > r.bottom) dismiss();
    }}>
    <div class={css.header}>
      <div class={css.heading}>
        <Show when={props.icon}><span class={css.headerIcon} aria-hidden="true">{props.icon}</span></Show>
        <strong class={css.title}>{props.title}</strong>
        <Show when={props.aside}><span class={css.aside}>{props.aside}</span></Show>
        <Show when={props.by}><span class={css.by}>{props.by}</span></Show>
      </div>
      {props.actions}
      <Show when={props.confirm}>{confirm =>
        <button type="button" class={css.confirm} aria-label={confirm().label} data-tip={confirm().label}
          disabled={confirm().disabled} onClick={() => confirm().run()}>
          {confirm().icon ?? <Check aria-hidden="true"/>}
        </button>}
      </Show>
    </div>
    {props.children}
  </dialog>;
}

/** A quiet round header button with an icon and its words as the tip. */
export function SheetButton(props: { label: string; disabled?: boolean; run: () => void; children: JSX.Element }) {
  return <button type="button" class={css.quiet} aria-label={props.label} data-tip={props.label}
    disabled={props.disabled} onClick={() => props.run()}>{props.children}</button>;
}
