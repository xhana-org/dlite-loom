import { createEffect, createSignal, For, onSettled } from "solid-js";
import { openMenu } from "../../../shared/interactions/contextMenu";
import { buildTerminalMenu } from "../../../shared/interactions/menus";
import { Line } from "../grid/Line";
import { terminalCell } from "../grid/prose";
import { useTerminal } from "../state/terminalContext";
import { createImeGuard } from "../imeInput";
import * as css from "./TerminalSurface.css";

export function TerminalSurface() {
  const session = useTerminal();

  let surface!: HTMLDivElement;
  let measure!: HTMLSpanElement;
  let keyboard!: HTMLTextAreaElement;

  const [preedit, setPreedit] = createSignal("");
  const ime = createImeGuard();
  let pinned = true;

  function targetScrollTop(frame = session.terminalFrame()) {
    if (!frame || !surface.clientHeight) return 0;
    let last = frame.cursor?.[0] ?? -1;
    for (let i = frame.rows.length - 1; i > last; i--) {
      if (frame.rows[i]!.runs.length) { last = i; break; }
    }
    if (last < 0) return 0;
    const line = measure.getBoundingClientRect().height || (frame.rows.length ? surface.scrollHeight / frame.rows.length : 0);
    return Math.max(0, Math.ceil((last + 1) * line) - surface.clientHeight);
  }
  const scrollToActive = (frame = session.terminalFrame()) => {
    if (surface.clientHeight) surface.scrollTop = targetScrollTop(frame);
  };
  const atEnd = () => targetScrollTop() - surface.scrollTop < 32;
  const focus = () => keyboard.focus({ preventScroll: true });

  let caret!: HTMLSpanElement;
  let preeditBox!: HTMLSpanElement;
  // The cursor's place goes on the three things drawn there, never on the surface: a custom property inherits,
  // so there every frame would restyle every run of the screen.
  createEffect(() => session.terminalFrame()?.cursor, cursor => {
    for (const el of [caret, preeditBox, keyboard]) {
      el.style.setProperty("--cursor-row", String(cursor?.[0] ?? 0));
      el.style.setProperty("--cursor-column", String(cursor?.[1] ?? 0));
    }
  });

  // Keep scrolled to bottom and keep the cursor horizontally in view on frame updates.
  createEffect(session.terminalFrame, next => {
    if (!next) return;
    const follow = pinned;
    if (follow) {
      requestAnimationFrame(() => scrollToActive(next));
    }
    // A line wider than the pane scrolls sideways to keep the cursor in view while typing.
    if (next.cursor) {
      requestAnimationFrame(() => {
        const cell = measure.getBoundingClientRect().width, at = next.cursor![1] * cell;
        if (at < surface.scrollLeft || at + cell * 2 > surface.scrollLeft + surface.clientWidth) {
          surface.scrollLeft = Math.max(0, at - surface.clientWidth / 2);
        }
      });
    }
  });

  createEffect(session.focusSeq, seq => {
    if (seq) focus();
  });

  function activate(e: MouseEvent | KeyboardEvent) {
    const target = e.target instanceof Element ? e.target.closest<HTMLElement>("[data-link]")?.dataset.link : null;
    if (!target) return;
    if (e instanceof KeyboardEvent && e.key !== "Enter") return;
    if (e instanceof MouseEvent && window.getSelection()?.toString()) return;
    e.preventDefault();
    e.stopPropagation();
    void session.openLink(target, e.ctrlKey || e.metaKey);
  }

  function clickSurface(e: MouseEvent) {
    if (window.getSelection()?.toString() || !(e.target instanceof Element) || e.target.closest("[data-link]")) return;
    focus();
    const first = session.terminalFrame()?.mouse_start;
    if (first == null || e.shiftKey || e.button !== 0) return;
    const cell = terminalCell(e.clientX, e.clientY, measure.getBoundingClientRect());
    const { cols, rows } = session.size();
    const x = cell.x, y = cell.y - first;
    if (x > 0 && x <= cols && y > 0 && y <= rows) void session.write({ Click: { x, y } });
  }

  // A full-screen program (alternate screen) has no scrollback here; it scrolls itself.
  function wheelSurface(e: WheelEvent) {
    if (!session.live() || surface.scrollHeight > surface.clientHeight + 1 || !e.deltaY) return;
    e.preventDefault();
    const cell = terminalCell(e.clientX, e.clientY, measure.getBoundingClientRect());
    const { cols, rows } = session.size();
    const x = Math.min(cols, Math.max(1, cell.x));
    const y = Math.min(rows, Math.max(1, cell.y));
    const up = e.deltaY < 0;
    const steps = Math.min(5, Math.max(1, Math.round(Math.abs(e.deltaY) / 40)));
    // A shell that can't take wheel input refuses it; that is not an error to show.
    for (let i = 0; i < steps && session.pending() < 64; i++) void session.write({ Wheel: { x, y, up } });
  }

  function outputMenu(e: MouseEvent) {
    const t = e.target;
    if (t instanceof HTMLTextAreaElement || t instanceof HTMLInputElement) return;
    const sel = window.getSelection();
    const selectedText = sel && !sel.isCollapsed && surface.contains(sel.anchorNode) && surface.contains(sel.focusNode)
      ? sel.toString() : "";
    if (openMenu(e.clientX, e.clientY, buildTerminalMenu({ selectedText, body: surface }))) e.preventDefault();
  }

  function type() {
    if (ime.isComposing() || !keyboard.value) return;
    // An Enter held from the composition is replayed as a key, not as a typed newline.
    const text = ime.heldKey() === "Enter" ? keyboard.value.replace(/\r?\n$/, "") : keyboard.value;
    keyboard.value = "";
    if (!text) return;
    if (session.ctrlMod() && text.length === 1 && text.charCodeAt(0) < 128) {
      session.clearCtrl();
      void session.write({ Key: { key: text, ctrl: true, alt: false, shift: false } });
      return;
    }
    void session.write({ Text: text });
  }

  function keydown(e: KeyboardEvent) {
    e.stopPropagation();
    if (ime.beforeKeyDown(e)) return;
    if (e.metaKey || e.ctrlKey && e.code === "KeyV") return;
    if (e.ctrlKey && e.code === "KeyC" && window.getSelection()?.toString()) return;
    if (!["Enter", "Escape", "Tab", "Backspace", "Delete", "Insert", "Home", "End", "PageDown", "PageUp",
      "ArrowLeft", "ArrowRight", "ArrowUp", "ArrowDown"].includes(e.key) &&
      !((e.ctrlKey || e.altKey) && e.key.length === 1)) return;
    e.preventDefault();
    const ctrl = e.ctrlKey || session.ctrlMod();
    if (session.ctrlMod()) session.clearCtrl();
    void session.write({ Key: { key: e.key, ctrl, alt: e.altKey, shift: e.shiftKey } });
  }

  function endComposition() {
    ime.end(
      () => {
        setPreedit(() => "");
        type();
      },
      key => {
        if (session.live()) void session.write({ Key: key });
      },
    );
  }

  onSettled(() => {
    surface.addEventListener("click", activate, true);
    surface.addEventListener("keydown", activate, true);
    const noteEnd = () => { pinned = atEnd(); };
    let lastHeight = 0;
    // The shell is as many columns wide as the view holds; the cell changes with the font size.
    const shrink = new ResizeObserver(() => {
      const cell = measure.getBoundingClientRect().width;
      if (surface.clientWidth && cell) session.fitColumns(Math.floor(surface.clientWidth / cell));
      const was = lastHeight;
      lastHeight = surface.clientHeight;
      if (surface.clientHeight < was && pinned) scrollToActive();
    });
    surface.addEventListener("scroll", noteEnd, { passive: true });
    shrink.observe(surface);
    shrink.observe(measure);
    return () => {
      surface.removeEventListener("click", activate, true);
      surface.removeEventListener("keydown", activate, true);
      surface.removeEventListener("scroll", noteEnd);
      shrink.disconnect();
      ime.dispose();
    };
  });

  return <div class={css.surface} ref={surface} data-surface="yes" onContextMenu={outputMenu}
    onClick={clickSurface} onWheel={wheelSurface}>
    <div class={css.sheet}>
      <span class={css.measure} ref={measure}>M</span>
      <For each={session.terminalFrame()?.rows ?? []} keyed={false}>{row =>
        <div class={css.row}><Line row={row()} fixed /></div>}
      </For>
      <span ref={caret} class={css.cursor} hidden={!session.terminalFrame()?.cursor} />
      {/* The syllable being composed is drawn at the cursor; the shell only gets it on commit. */}
      <span ref={preeditBox} class={css.preedit} hidden={!preedit() || !session.terminalFrame()?.cursor}>{preedit()}</span>
      {/* Kept at the cursor so the IME candidate window opens there. */}
      <textarea ref={keyboard} class={css.keyboard} aria-label="터미널 입력" spellcheck={false}
        onKeyDown={keydown} onInput={e => { if (!e.isComposing) type(); }}
        onCompositionStart={() => ime.start()}
        onCompositionUpdate={e => setPreedit(() => e.data)}
        onCompositionEnd={endComposition} onBlur={() => setPreedit(() => "")}
        onPaste={e => {
          e.preventDefault();
          void session.write({ Paste: e.clipboardData?.getData("text/plain") ?? "" });
        }} />
    </div>
  </div>;
}
