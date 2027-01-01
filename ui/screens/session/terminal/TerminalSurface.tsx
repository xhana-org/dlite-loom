import { createEffect, createSignal, For, onSettled } from "solid-js";
import { openMenu } from "../../../shared/interactions/contextMenu";
import { buildTerminalMenu } from "../../../shared/interactions/menus";
import { responsive } from "../../../shared/tokens/responsive";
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

  // Only a shown tab has its rows in the document; a hidden one keeps the frame they come from. Shown again,
  // it is where the user left it: at the end, or on the same line.
  const shownFrame = () => session.active() ? session.terminalFrame() : undefined;
  let top = 0, topFirst = 0;
  createEffect(shownFrame, (next, before) => {
    if (!next) return;
    if (pinned) requestAnimationFrame(() => scrollToActive(next));
    else if (!before) surface.scrollTop = top - (next.first - topFirst) * measure.getBoundingClientRect().height;
  });

  // A phone opens its keyboard at the next press of anything while a text field has the focus, so there only
  // a press on the terminal gives it.
  createEffect(session.focusSeq, seq => {
    if (seq && !matchMedia(responsive.touch).matches) focus();
  });

  let hoveredLinks: HTMLElement[] = [];
  function clearLinkHover() {
    for (const el of hoveredLinks) delete el.dataset.linkHover;
    hoveredLinks = [];
  }
  function hoverLink(e: MouseEvent) {
    const hit = e.target instanceof Element ? e.target.closest<HTMLElement>("[data-link]") : null;
    if (!hit) { clearLinkHover(); return; }
    if (hoveredLinks.includes(hit)) return;
    clearLinkHover();
    const href = hit.dataset.link;
    const row = hit.parentElement;
    if (!href || !row) return;
    const collect = (r: Element | null) => {
      if (!r || !r.classList.contains(css.row)) return false;
      let found = false;
      for (const el of r.querySelectorAll<HTMLElement>("[data-link]")) {
        if (el.dataset.link === href) { el.dataset.linkHover = ""; hoveredLinks.push(el); found = true; }
      }
      return found;
    };
    collect(row);
    for (let p = row.previousElementSibling; collect(p); p = p!.previousElementSibling);
    for (let n = row.nextElementSibling; collect(n); n = n!.nextElementSibling);
  }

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

  // A full-screen program (alternate screen) has no scrollback here; it scrolls itself. Ctrl+wheel sizes the text (Session).
  function wheelSurface(e: WheelEvent) {
    if (e.ctrlKey || !session.live() || surface.scrollHeight > surface.clientHeight + 1 || !e.deltaY) return;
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
    const { ctrl, alt } = session.held();
    if ((ctrl || alt) && text.length === 1 && text.charCodeAt(0) < 128) {
      void session.write({ Key: { key: text, ...session.takeHeld(), shift: false } });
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
    const held = session.takeHeld();
    void session.write({ Key: { key: e.key, ctrl: e.ctrlKey || held.ctrl, alt: e.altKey || held.alt, shift: e.shiftKey } });
  }

  function commit() {
    ime.reset();
    setPreedit(() => "");
    type();
  }

  function endComposition() {
    session.compose(null);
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
    const noteEnd = () => {
      if (!surface.clientHeight) return;
      pinned = atEnd();
      top = surface.scrollTop;
      topFirst = session.terminalFrame()?.first ?? 0;
    };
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

  return <div class={css.surface} ref={surface} onContextMenu={outputMenu}
    onClick={clickSurface} onWheel={wheelSurface} onMouseOver={hoverLink} onMouseLeave={clearLinkHover}>
    <div class={css.sheet}>
      <span class={css.measure} ref={measure}>M</span>
      {/* By row: a row held unchanged keeps its element as the lines above it scroll away. */}
      <For each={shownFrame()?.rows ?? []}>{row =>
        <div class={css.row}><Line row={row} fixed /></div>}
      </For>
      <span ref={caret} class={css.cursor} hidden={!session.terminalFrame()?.cursor} />
      {/* The syllable being composed is drawn at the cursor; the shell only gets it on commit. */}
      <span ref={preeditBox} class={css.preedit} hidden={!preedit() || !session.terminalFrame()?.cursor}>{preedit()}</span>
      {/* Kept at the cursor so the IME candidate window opens there. */}
      <textarea ref={keyboard} class={css.keyboard} aria-label="터미널 입력"
        onKeyDown={keydown} onInput={e => { if (!e.isComposing) type(); }}
        onCompositionStart={() => { ime.start(); session.compose(commit); }}
        onCompositionUpdate={e => setPreedit(() => e.data)}
        onCompositionEnd={endComposition} onBlur={() => setPreedit(() => "")}
        onPaste={e => {
          e.preventDefault();
          void session.write({ Paste: e.clipboardData?.getData("text/plain") ?? "" });
        }} />
    </div>
  </div>;
}
