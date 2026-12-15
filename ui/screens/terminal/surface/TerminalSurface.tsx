import { createEffect, createSignal, For, onSettled } from "solid-js";
import { openMenu } from "../../../shared/interactions/contextMenu";
import { buildTerminalMenu } from "../../../shared/interactions/menus";
import { FitSheet } from "../grid/FitSheet";
import { Line } from "../grid/Line";
import { terminalCell } from "../grid/prose";
import { useTerminal } from "../session/terminalContext";
import { createImeGuard } from "./imeInput";
import * as css from "./TerminalSurface.css";

export function TerminalSurface() {
  const session = useTerminal();

  let surface!: HTMLDivElement;
  let measure!: HTMLSpanElement;
  let keyboard!: HTMLTextAreaElement;
  const [preedit, setPreedit] = createSignal("");
  const ime = createImeGuard();
  let pinned = true;

  const atEnd = () => surface.scrollHeight - surface.scrollTop - surface.clientHeight < 32;
  const focus = () => keyboard.focus({ preventScroll: true });

  createEffect(() => session.terminalFrame()?.cursor, cursor => {
    surface.style.setProperty("--cursor-row", String(cursor?.[0] ?? 0));
    surface.style.setProperty("--cursor-column", String(cursor?.[1] ?? 0));
  });

  // Keep scrolled to bottom and keep the cursor horizontally in view on frame updates.
  createEffect(session.terminalFrame, next => {
    if (!next || session.chat()) return;
    const follow = pinned;
    if (follow) {
      requestAnimationFrame(() => {
        if (surface.clientHeight) surface.scrollTop = surface.scrollHeight;
      });
    }
    // A terminal wider than the pane scrolls sideways to keep the cursor in view while typing.
    if (next.cursor && !session.fitTerminal()) {
      requestAnimationFrame(() => {
        const cell = measure.getBoundingClientRect().width, at = next.cursor![1] * cell;
        if (at < surface.scrollLeft || at + cell * 2 > surface.scrollLeft + surface.clientWidth) {
          surface.scrollLeft = Math.max(0, at - surface.clientWidth / 2);
        }
      });
    }
  });

  createEffect(session.focusSeq, seq => {
    if (seq && !session.chat()) focus();
  });

  createEffect(session.chat, isChat => {
    if (!isChat && pinned) requestAnimationFrame(() => { surface.scrollTop = surface.scrollHeight; });
  });

  createEffect(session.originalSize, () => {
    const follow = atEnd();
    requestAnimationFrame(() => {
      if (session.fitTerminal()) surface.scrollLeft = 0;
      if (follow) surface.scrollTop = surface.scrollHeight;
    });
  });

  function activate(e: MouseEvent | KeyboardEvent) {
    const target = e.target instanceof Element ? e.target.closest<HTMLElement>("[data-link]")?.dataset.link : null;
    if (!target) return;
    if (e instanceof KeyboardEvent && e.key !== "Enter") return;
    if (e instanceof MouseEvent && window.getSelection()?.toString()) return;
    e.preventDefault();
    e.stopPropagation();
    void session.openLink(target);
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
    if (session.chat() || !session.live() || surface.scrollHeight > surface.clientHeight + 1 || !e.deltaY) return;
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
    const head = session.agent.takeRole();
    if (head) void session.write({ Paste: head });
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
    void session.write({ Key: { key: e.key, ctrl: e.ctrlKey, alt: e.altKey, shift: e.shiftKey } }).then(ok => {
      if (ok && e.key === "Enter") session.markSubmission();
    });
  }

  function endComposition() {
    session.setComposing(false);
    ime.end(
      () => {
        setPreedit(() => "");
        type();
      },
      key => {
        if (!session.live()) return;
        void session.write({ Key: key }).then(ok => {
          if (ok && key.key === "Enter") session.markSubmission();
        });
      },
    );
  }

  onSettled(() => {
    surface.addEventListener("click", activate, true);
    surface.addEventListener("keydown", activate, true);
    const noteEnd = () => { pinned = atEnd(); };
    let lastHeight = 0;
    const shrink = new ResizeObserver(() => {
      const was = lastHeight;
      lastHeight = surface.clientHeight;
      if (surface.clientHeight < was && pinned) surface.scrollTop = surface.scrollHeight;
    });
    surface.addEventListener("scroll", noteEnd, { passive: true });
    shrink.observe(surface);
    return () => {
      surface.removeEventListener("click", activate, true);
      surface.removeEventListener("keydown", activate, true);
      surface.removeEventListener("scroll", noteEnd);
      shrink.disconnect();
      ime.dispose();
    };
  });

  return <div class={css.surface} ref={surface} data-surface="yes" inert={session.chat()} onContextMenu={outputMenu}
    aria-hidden={session.chat() ? "true" : "false"}
    data-original={session.originalSize() ? "yes" : undefined}
    onClick={clickSurface} onWheel={wheelSurface}>
    <FitSheet fit={session.fitTerminal()} terminal>
      <span class={css.measure} ref={measure}>M</span>
      <For each={session.terminalFrame()?.rows ?? []} keyed={false}>{row =>
        <div class={css.row}><Line row={row()} fixed /></div>}
      </For>
      <span class={css.cursor} hidden={!session.terminalFrame()?.cursor} />
      {/* The syllable being composed is drawn at the cursor; the shell only gets it on commit. */}
      <span class={css.preedit} hidden={!preedit() || !session.terminalFrame()?.cursor}>{preedit()}</span>
      {/* Kept at the cursor so the IME candidate window opens there. */}
      <textarea ref={keyboard} class={css.keyboard} aria-label="?곕??????낅젰" spellcheck={false}
        onKeyDown={keydown} onInput={e => { if (!e.isComposing) type(); }}
        onCompositionStart={() => { ime.start(); session.setComposing(true); }}
        onCompositionUpdate={e => setPreedit(() => e.data)}
        onCompositionEnd={endComposition} onBlur={() => setPreedit(() => "")}
        onPaste={e => {
          e.preventDefault();
          void session.write({ Paste: session.agent.takeRole() + (e.clipboardData?.getData("text/plain") ?? "") });
        }} />
    </FitSheet>
  </div>;
}
