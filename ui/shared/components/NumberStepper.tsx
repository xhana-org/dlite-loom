import ChevronLeft from "@lucide/solid/icons/chevron-left";
import ChevronRight from "@lucide/solid/icons/chevron-right";
import { createSignal, onSettled, Show } from "solid-js";
import * as css from "./NumberStepper.css";

const HOLD_DELAY_MS = 320;
const TICK_SLOW_MS = 85;
const TICK_MID_MS = 55;
const TICK_FAST_MS = 40;
const MID_AFTER_MS = 900;
const FAST_AFTER_MS = 1800;

const fmt = (n: number) => n.toLocaleString();

function rangeText(min: number | null | undefined, max: number | null | undefined): string {
  if (min != null && max != null) return `${fmt(min)}~${fmt(max)}`;
  if (min != null) return `${fmt(min)} 이상`;
  if (max != null) return `${fmt(max)} 이하`;
  return "정수 입력";
}

/**
 * Flat inline numeric stepper (`< {$value}{$unit} >`) matching `CyclePicker`.
 * Supports click-to-edit direct input, empty-input fallback placeholder, in-place danger range error,
 * and chevron click / long-press accelerated stepping.
 */
export function NumberStepper(props: {
  label?: string | null;
  "aria-labelledby"?: string | null;
  value: number;
  min?: number | null;
  max?: number | null;
  step?: number | null;
  fallback?: number | null;
  unit?: string | null;
  disabled?: boolean;
  save: (value: number) => void;
}) {
  let inputEl: HTMLInputElement | undefined;
  const [editing, setEditing] = createSignal(false);
  const [draft, setDraft] = createSignal("");
  const [invalid, setInvalid] = createSignal(false);
  const [preview, setPreview] = createSignal<number | null>(null);
  const [holding, setHolding] = createSignal<-1 | 0 | 1>(0);

  // Live press/hold state outside signals (UI 4-2).
  let activePointer: number | null = null;
  let holdDir: -1 | 0 | 1 = 0;
  let holdValue = 0;
  let holdStart = 0;
  let holdTimer: number | undefined;
  let holdChanged = false;

  const baseStep = () => {
    const s = props.step;
    return s != null && Number.isFinite(s) && s > 0 ? s : 1;
  };

  const shownValue = () => preview() ?? props.value;

  const canDec = () => !props.disabled && (props.min == null || shownValue() > props.min);
  const canInc = () => !props.disabled && (props.max == null || shownValue() < props.max);

  const placeholderText = () => {
    const fb = props.fallback;
    if (fb == null) return undefined;
    return `기본값: ${fmt(fb)}`;
  };

  function clamp(n: number): number {
    let next = n;
    if (props.min != null) next = Math.max(props.min, next);
    if (props.max != null) next = Math.min(props.max, next);
    return next;
  }

  function clearHoldTimer() {
    if (holdTimer !== undefined) {
      window.clearTimeout(holdTimer);
      holdTimer = undefined;
    }
  }

  onSettled(() => clearHoldTimer);

  function acceleratedStep(elapsedMs: number): number {
    const unitStep = baseStep();
    const span = props.min != null && props.max != null ? Math.max(1, props.max - props.min) : 100;
    if (elapsedMs >= FAST_AFTER_MS) {
      const mult = Math.max(10, Math.round(span / (unitStep * 50)));
      return unitStep * mult;
    }
    if (elapsedMs >= MID_AFTER_MS) {
      const mult = Math.max(5, Math.round(span / (unitStep * 200)));
      return unitStep * mult;
    }
    return unitStep;
  }

  function applyStep(delta: number) {
    const next = clamp(holdValue + delta);
    if (next === holdValue) return false;
    holdValue = next;
    holdChanged = true;
    setPreview(() => next);
    return true;
  }

  function scheduleHoldTick() {
    const elapsed = performance.now() - holdStart;
    const delay = elapsed >= FAST_AFTER_MS ? TICK_FAST_MS : elapsed >= MID_AFTER_MS ? TICK_MID_MS : TICK_SLOW_MS;
    holdTimer = window.setTimeout(() => {
      holdTimer = undefined;
      if (activePointer === null || holdDir === 0) return;
      const delta = holdDir * acceleratedStep(performance.now() - holdStart);
      if (applyStep(delta)) scheduleHoldTick();
    }, delay);
  }

  function beginHold(e: PointerEvent, dir: -1 | 1) {
    if (props.disabled || e.button !== 0 || activePointer !== null) return;
    e.preventDefault();
    if (editing()) setEditing(() => false);
    setInvalid(() => false);
    activePointer = e.pointerId;
    holdDir = dir;
    holdValue = props.value;
    holdStart = performance.now();
    holdChanged = false;
    (e.currentTarget as HTMLElement).setPointerCapture(e.pointerId);
    setHolding(() => dir);

    applyStep(dir * baseStep());
    clearHoldTimer();
    holdTimer = window.setTimeout(() => {
      holdTimer = undefined;
      if (activePointer === null || holdDir === 0) return;
      if (applyStep(holdDir * baseStep())) scheduleHoldTick();
    }, HOLD_DELAY_MS);
  }

  function endHold(e: PointerEvent, cancel = false) {
    if (activePointer !== e.pointerId) return;
    clearHoldTimer();
    const committed = !cancel && holdChanged ? holdValue : null;
    activePointer = null;
    holdDir = 0;
    holdChanged = false;
    setHolding(() => 0);
    setPreview(() => null);
    if (committed !== null && committed !== props.value) {
      props.save(committed);
    }
  }

  function startEdit() {
    if (props.disabled) return;
    setInvalid(() => false);
    setDraft(() => String(props.value));
    setEditing(() => true);
    requestAnimationFrame(() => {
      inputEl?.focus({ preventScroll: true });
      inputEl?.select();
    });
  }

  function commitDraft() {
    if (!editing()) return;
    const raw = draft().trim();
    setEditing(() => false);
    if (!raw) {
      setInvalid(() => false);
      if (props.fallback != null && props.fallback !== props.value) {
        props.save(props.fallback);
      }
      return;
    }
    const parsed = Number(raw);
    const outOfRange = !Number.isInteger(parsed)
      || (props.min != null && parsed < props.min)
      || (props.max != null && parsed > props.max);
    if (outOfRange) {
      setInvalid(() => true);
      return;
    }
    setInvalid(() => false);
    if (parsed !== props.value) props.save(parsed);
  }

  function cancelEdit() {
    setEditing(() => false);
    setInvalid(() => false);
  }

  function onInputKeyDown(e: KeyboardEvent) {
    if (e.key === "Enter" && !e.isComposing) {
      e.preventDefault();
      commitDraft();
    } else if (e.key === "Escape") {
      e.preventDefault();
      e.stopPropagation();
      cancelEdit();
    } else if (e.key === "ArrowUp" || e.key === "ArrowDown") {
      e.preventDefault();
      const base = Number.isInteger(Number(draft().trim())) ? Number(draft().trim()) : props.value;
      const mult = e.shiftKey ? 10 : 1;
      const next = clamp(base + (e.key === "ArrowUp" ? 1 : -1) * baseStep() * mult);
      setDraft(() => String(next));
    }
  }

  return (
    <div
      class={css.stepper}
      role="group"
      data-stepper=""
      aria-label={props["aria-labelledby"] ? undefined : (props.label ?? undefined)}
      aria-labelledby={props["aria-labelledby"] ?? undefined}
      aria-disabled={props.disabled ? "true" : undefined}
      data-invalid={invalid() ? "" : undefined}
      data-gesture=""
    >
      <button
        type="button"
        class={css.chevron}
        tabindex={-1}
        disabled={!canDec() && holding() !== -1}
        data-holding={holding() === -1 ? "" : undefined}
        aria-label="감소"
        onPointerDown={e => beginHold(e, -1)}
        onPointerUp={e => endHold(e)}
        onPointerCancel={e => endHold(e, true)}
        onLostPointerCapture={e => endHold(e)}
      >
        <ChevronLeft aria-hidden="true" />
      </button>

      <div class={css.field} onClick={() => { if (!editing()) startEdit(); }}>
        <Show when={editing()} fallback={
          <Show when={!invalid()} fallback={
            <span class={css.rangeError} role="alert">{rangeText(props.min, props.max)}</span>
          }>
            <span class={css.display}>
              <span>{fmt(shownValue())}</span>
              <Show when={props.unit}>{u => <span class={css.unit}>{u()}</span>}</Show>
            </span>
          </Show>
        }>
          <input
            ref={inputEl}
            class={css.input}
            inputmode="numeric"
            aria-label={props["aria-labelledby"] ? undefined : (props.label ?? undefined)}
            aria-labelledby={props["aria-labelledby"] ?? undefined}
            aria-invalid={invalid() ? "true" : undefined}
            value={draft()}
            placeholder={placeholderText()}
            onInput={e => setDraft(() => e.currentTarget.value)}
            onBlur={commitDraft}
            onKeyDown={onInputKeyDown}
          />
        </Show>
      </div>

      <button
        type="button"
        class={css.chevron}
        tabindex={-1}
        disabled={!canInc() && holding() !== 1}
        data-holding={holding() === 1 ? "" : undefined}
        aria-label="증가"
        onPointerDown={e => beginHold(e, 1)}
        onPointerUp={e => endHold(e)}
        onPointerCancel={e => endHold(e, true)}
        onLostPointerCapture={e => endHold(e)}
      >
        <ChevronRight aria-hidden="true" />
      </button>
    </div>
  );
}
