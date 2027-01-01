import TriangleExclamationPoint from "@lucide/solid/icons/triangle-exclamation-point";
import { createSignal, onSettled, Show } from "solid-js";
import { attachSheetPull, type SheetPullHandle } from "../interactions/sheetPull";
import { shouldReduceMotion } from "../state/settings";
import { responsive } from "../tokens/responsive";
import * as css from "./DangerConfirm.css";

const DEFAULT_HOLD_MS = 1400;

export interface DangerConfirmOptions {
  /** Primary warning heading. */
  title: string;
  /** Short one-line description of the irreversible consequence. */
  description?: string;
  /** Action label on the long-press confirm button (e.g. "변경 버리기"). */
  confirmLabel: string;
  /** Label for the cancel button (default: "취소"). */
  cancelLabel?: string;
  /** Required hold duration in milliseconds (default: 1600). */
  holdMs?: number;
}

const [request, setRequest] = createSignal<DangerConfirmOptions | null>(null);
let resolve: ((confirmed: boolean) => void) | undefined;

/** Opens a destructive-action warning dialog that requires holding the confirm button to execute. */
export function confirmDanger(options: DangerConfirmOptions): Promise<boolean> {
  if (resolve) return Promise.resolve(false);
  return new Promise<boolean>(done => {
    resolve = done;
    setRequest(() => options);
  });
}

function finish(confirmed: boolean) {
  const done = resolve;
  resolve = undefined;
  setRequest(() => null);
  done?.(confirmed);
}

/** Globally mounted warning dialog with a hold-to-confirm progress button. */
export function DangerConfirm() {
  return <Show when={request()} keyed>{opts => <DangerPanel options={opts} />}</Show>;
}

function DangerPanel(props: { options: DangerConfirmOptions }) {
  let dialog!: HTMLDialogElement;
  let holdBtn!: HTMLButtonElement;
  let pullHandle: SheetPullHandle | undefined;

  const holdMs = () => Math.max(400, props.options.holdMs ?? DEFAULT_HOLD_MS);
  const [holding, setHolding] = createSignal(false);

  const compactMedia = window.matchMedia(responsive.compact);
  const [compact, setCompact] = createSignal(compactMedia.matches);
  let rafId: number | undefined;
  let activePointer: number | null = null;
  let keyHolding = false;
  let settled = false;

  function setProgress(ratio: number) {
    holdBtn?.style.setProperty("--hold-progress", String(ratio));
  }

  function stopHold() {
    if (rafId !== undefined) {
      cancelAnimationFrame(rafId);
      rafId = undefined;
    }
    activePointer = null;
    keyHolding = false;
    setHolding(() => false);
    setProgress(0);
  }

  function beginHold() {
    if (settled || rafId !== undefined) return;
    const duration = holdMs();
    const start = performance.now();
    setHolding(() => true);

    const tick = (now: number) => {
      if (settled) return;
      const ratio = Math.min(1, (now - start) / duration);
      setProgress(ratio);
      if (ratio >= 1) {
        settled = true;
        rafId = undefined;
        activePointer = null;
        keyHolding = false;
        navigator.vibrate?.(15);
        finish(true);
        return;
      }
      rafId = requestAnimationFrame(tick);
    };
    rafId = requestAnimationFrame(tick);
  }

  function dismiss() {
    if (settled) return;
    stopHold();
    if (pullHandle) pullHandle.dismiss();
    else {
      settled = true;
      finish(false);
    }
  }

  onSettled(() => {
    const syncCompact = () => {
      setCompact(() => compactMedia.matches);
      if (!compactMedia.matches) stopHold();
    };
    compactMedia.addEventListener("change", syncCompact);
    pullHandle = attachSheetPull(dialog, {
      enabled: () => compact() && !holding(),
      onDismiss: () => {
        if (settled) return;
        settled = true;
        stopHold();
        finish(false);
      },
      reducedMotion: shouldReduceMotion,
    });
    dialog.showModal();
    return () => {
      compactMedia.removeEventListener("change", syncCompact);
      stopHold();
      pullHandle?.stop();
      pullHandle = undefined;
      dialog.close();
      if (!settled && resolve) {
        settled = true;
        finish(false);
      }
    };
  });

  function confirmNow() {
    if (settled) return;
    settled = true;
    finish(true);
  }

  function onHoldPointerDown(e: PointerEvent) {
    if (e.pointerType === "mouse" && e.button !== 0) return;
    e.preventDefault();
    e.stopPropagation();
    activePointer = e.pointerId;
    try {
      holdBtn.setPointerCapture(e.pointerId);
    } catch {
      // Ignore if pointer capture is unavailable on synthetic events.
    }
    beginHold();
  }

  function onHoldPointerEnd(e: PointerEvent) {
    if (activePointer !== e.pointerId) return;
    if (holdBtn.hasPointerCapture(e.pointerId)) holdBtn.releasePointerCapture(e.pointerId);
    if (!settled) stopHold();
  }

  function onHoldKeyDown(e: KeyboardEvent) {
    if (e.key !== " " && e.key !== "Enter") return;
    e.preventDefault();
    if (e.repeat || keyHolding) return;
    keyHolding = true;
    beginHold();
  }

  function onHoldKeyUp(e: KeyboardEvent) {
    if (!keyHolding || (e.key !== " " && e.key !== "Enter")) return;
    e.preventDefault();
    if (!settled) stopHold();
  }

  return (
    <dialog
      ref={dialog}
      class={css.dialog}
      role="alertdialog"
      aria-labelledby="danger-confirm-title"
      aria-describedby={props.options.description ? "danger-confirm-desc" : undefined}
      onClick={e => { if (e.target === dialog) dismiss(); }}
      onCancel={e => { e.preventDefault(); dismiss(); }}
    >
      <span class={css.grabber} aria-hidden="true" />
      <div class={css.content}>
        <span class={css.badge} aria-hidden="true">
          <TriangleExclamationPoint />
        </span>
        <div class={css.headText}>
          <h2 id="danger-confirm-title" class={css.title}>{props.options.title}</h2>
          <Show when={props.options.description}>
            {desc => <p id="danger-confirm-desc" class={css.description}>{desc()}</p>}
          </Show>
        </div>
      </div>
      <footer class={css.footer}>
        <button type="button" class={css.cancelButton} onClick={dismiss}>
          {props.options.cancelLabel ?? "취소"}
        </button>
        <Show when={compact()} fallback={
          <button
            type="button"
            class={css.confirmButton}
            onClick={confirmNow}
          >
            {props.options.confirmLabel}
          </button>
        }>
          <button
            ref={holdBtn}
            type="button"
            class={css.holdButton}
            data-holding={holding() ? "yes" : undefined}
            aria-label={`${props.options.confirmLabel} (길게 눌러 실행)`}
            onTouchStart={e => e.stopPropagation()}
            onContextMenu={e => e.preventDefault()}
            onPointerDown={onHoldPointerDown}
            onPointerUp={onHoldPointerEnd}
            onPointerCancel={onHoldPointerEnd}
            onLostPointerCapture={onHoldPointerEnd}
            onKeyDown={onHoldKeyDown}
            onKeyUp={onHoldKeyUp}
            onBlur={() => { if (keyHolding && !settled) stopHold(); }}
          >
            <span class={css.holdBase}>{props.options.confirmLabel}</span>
            <span class={css.holdFill} aria-hidden="true">{props.options.confirmLabel}</span>
          </button>
        </Show>
      </footer>
    </dialog>
  );
}
