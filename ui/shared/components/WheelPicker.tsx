import { createSignal, For, Show } from "solid-js";
import * as css from "./WheelPicker.css";

export type WheelOption = { value: string; label: string };
export type WheelColumn = {
  label: string;
  options: readonly WheelOption[];
  value: string;
};

const LOOPS = 3;

/**
 * Shared wheel-roller dialog (1-column or 2-column), centered on screen with circular wrap-around.
 * Each column scrolls independently with scroll-snap (no cross-column rollover).
 */
export function WheelPicker(props: {
  title: string;
  /** 1 column (single roller) or 2 columns (dual roller). */
  columns: readonly WheelColumn[];
  /** Optional glyph between columns in a 2-column roller (e.g. ":"). */
  separator?: string;
  /** Button label shown on the trigger. */
  display: string;
  disabled?: boolean;
  /** Called on confirm with the selected value of each column in order. */
  confirm: (values: string[]) => void;
}) {
  let sheet!: HTMLDialogElement;
  const wheels: HTMLDivElement[] = [];
  const [drafts, setDrafts] = createSignal<string[]>([]);

  const loopsOf = (len: number) => (len >= 3 ? LOOPS : 1);
  const middleOffset = (len: number) => (len >= 3 ? len : 0);

  function center(colIndex: number, logicalIndex: number) {
    const wheel = wheels[colIndex];
    const col = props.columns[colIndex];
    if (!wheel || !col || !col.options.length) return;
    const n = col.options.length;
    const wrapped = ((logicalIndex % n) + n) % n;
    const domIndex = middleOffset(n) + wrapped;
    const row = wheel.children[domIndex] as HTMLElement | undefined;
    if (!row) return;
    wheel.scrollTop = row.offsetTop - (wheel.clientHeight - row.offsetHeight) / 2;
    setDrafts(prev => {
      const next = [...prev];
      next[colIndex] = col.options[wrapped]!.value;
      return next;
    });
  }

  function open() {
    if (props.disabled) return;
    const initial = props.columns.map(c => c.value);
    setDrafts(() => initial);
    sheet.showModal();
    requestAnimationFrame(() => {
      props.columns.forEach((col, i) => {
        const idx = Math.max(0, col.options.findIndex(o => o.value === col.value));
        center(i, idx);
      });
      wheels[0]?.focus({ preventScroll: true });
    });
  }

  function apply() {
    const picked = props.columns.map((col, i) => drafts()[i] ?? col.value);
    sheet.close();
    props.confirm(picked);
  }

  function navigate(colIndex: number, e: KeyboardEvent) {
    const col = props.columns[colIndex];
    if (!col || !col.options.length) return;
    const current = drafts()[colIndex] ?? col.value;
    const idx = Math.max(0, col.options.findIndex(o => o.value === current));
    switch (e.key) {
      case "ArrowDown": center(colIndex, idx + 1); break;
      case "ArrowUp": center(colIndex, idx - 1); break;
      case "Home": center(colIndex, 0); break;
      case "End": center(colIndex, col.options.length - 1); break;
      case "Enter": apply(); break;
      default: return;
    }
    e.preventDefault();
  }

  function handleScroll(colIndex: number, col: WheelColumn, wheel: HTMLDivElement) {
    const n = col.options.length;
    if (!n) return;
    const height = wheel.firstElementChild?.getBoundingClientRect().height;
    if (!height) return;
    const raw = Math.round(wheel.scrollTop / height);
    const logical = ((raw % n) + n) % n;
    const value = col.options[logical]?.value;
    if (value !== undefined) {
      setDrafts(prev => {
        if (prev[colIndex] === value) return prev;
        const next = [...prev];
        next[colIndex] = value;
        return next;
      });
    }
    // Keep scroll position inside the middle copy for seamless circular scrolling.
    if (loopsOf(n) > 1) {
      const span = n * height;
      if (raw < n) wheel.scrollTop += span;
      else if (raw >= 2 * n) wheel.scrollTop -= span;
    }
  }

  function repeated(options: readonly WheelOption[]) {
    const count = loopsOf(options.length);
    const out: { key: string; option: WheelOption; logical: number }[] = [];
    for (let copy = 0; copy < count; copy++) {
      for (let i = 0; i < options.length; i++) {
        out.push({ key: `${copy}-${options[i]!.value}`, option: options[i]!, logical: i });
      }
    }
    return out;
  }

  return <>
    <button type="button" class={css.trigger} disabled={props.disabled} aria-haspopup="dialog"
      aria-label={`${props.title} · ${props.display}`} onClick={open}>
      {props.display}
    </button>
    <dialog ref={sheet} class={css.sheet} aria-label={props.title} onClick={e => {
      if (e.target !== sheet) return;
      const r = sheet.getBoundingClientRect();
      if (e.clientX < r.left || e.clientX > r.right || e.clientY < r.top || e.clientY > r.bottom) sheet.close();
    }}>
      <div class={css.actions}>
        <button type="button" onClick={() => sheet.close()}>취소</button>
        <strong>{props.title}</strong>
        <button type="button" disabled={props.disabled} onClick={apply}>완료</button>
      </div>
      <div class={css.track}>
        <div class={css.columns} data-dual={props.columns.length > 1 ? "yes" : undefined}>
          <For each={props.columns}>{(col, colIdx) => <>
            <Show when={colIdx() > 0 && props.separator}>
              <span class={css.sep} aria-hidden="true">{props.separator}</span>
            </Show>
            <div ref={el => { wheels[colIdx()] = el; }} class={css.wheel} tabindex={0} role="listbox"
              aria-label={col.label}
              onKeyDown={e => navigate(colIdx(), e)}
              onScroll={e => handleScroll(colIdx(), col, e.currentTarget)}>
              <For each={repeated(col.options)} keyed={item => item.key}>{item =>
                <div role="option" class={css.row}
                  aria-selected={(drafts()[colIdx()] ?? col.value) === item().option.value ? "true" : "false"}
                  onClick={() => center(colIdx(), item().logical)}>
                  {item().option.label}
                </div>}
              </For>
            </div>
          </>}</For>
        </div>
      </div>
    </dialog>
  </>;
}
