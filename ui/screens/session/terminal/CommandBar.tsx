import ArrowUp from "@lucide/solid/icons/arrow-up";
import ChevronsLeftRightEllipsis from "@lucide/solid/icons/chevrons-left-right-ellipsis";
import Keyboard from "@lucide/solid/icons/keyboard";
import X from "@lucide/solid/icons/x";
import { createEffect, createMemo, createSignal, onSettled, Show } from "solid-js";
import type { JSX } from "@solidjs/web";
import { can } from "../../../services/host";
import { dropArea } from "../../../shared/interactions/drag";
import { responsive } from "../../../shared/tokens/responsive";
import { createImeGuard } from "../imeInput";
import { commandHistory } from "../state/commandHistory";
import { lineEdit, oneLine, suggest, type CommandLine } from "../state/commandLine";
import { holdBack } from "../state/terminalBack";
import { useTerminal } from "../state/terminalContext";
import { globalPreviews } from "../state/views";
import { CommandList } from "./CommandList";
import { KeyPanel } from "./KeyPanel";
import * as css from "./CommandBar.css";

/** Keys the field has no use for, or none while it is empty: they go to the shell. */
const SHELL_KEYS = ["Tab", "Escape", "ArrowUp", "ArrowDown", "PageUp", "PageDown", "Insert"];
const EMPTY_KEYS = ["Backspace", "Delete", "ArrowLeft", "ArrowRight", "Home", "End"];
/** Ctrl chords of the field's own editing. */
const FIELD_CHORDS = ["KeyA", "KeyV", "KeyX", "KeyY", "KeyZ"];

/** The input bar under the terminal: the keys a phone lacks, and a field that is the shell's command line.
 * What is typed here is typed in the shell, and what the shell's line becomes shows here. */
export function CommandBar(props: {
  tab: string;
  placement?: "up" | "down";
  variant?: "bar" | "capsule";
  leading?: JSX.Element;
  class?: string;
}) {
  const session = useTerminal();
  const isCapsule = () => props.variant === "capsule";
  let bar!: HTMLDivElement, field!: HTMLInputElement;
  const ime = createImeGuard();
  /** The key panel is up; only its button changes that. The list, when asked for, stands in its place. */
  const [keys, setKeys] = createSignal(false);
  /** The user asked for the commands: by typing, a press on the field that holds something
   * or on the list's button, or an arrow. */
  const [open, setOpen] = createSignal(false);
  /** What the list is for: what the user typed, or nothing when its button opened it. An arrow's
   * pick fills the field without changing it. */
  const [query, setQuery] = createSignal("");
  const [picked, setPicked] = createSignal(-1);
  let filled: string | null = null;
  /** The line has something to run: the list's button makes way for the one that runs it. */
  const typed = () => !!session.commandLine().text;
  const usable = () => session.live() && can("manage");
  const matches = () => session.atPrompt() ? suggest(commandHistory(), query()) : [];
  const listed = createMemo(() => open() ? matches() : []);

  /** The field's cursor, in characters. */
  const caret = () => [...field.value.slice(0, field.selectionStart ?? 0)].length;
  /** Brings the field to the line: its text and, while the field is in use, its cursor. */
  function show(line: CommandLine) {
    if (field.value !== line.text) {
      field.value = line.text;
      ime.reset();
    }
    if (document.activeElement !== field || ime.isComposing() || caret() === line.cursor) return;
    const at = [...line.text].slice(0, line.cursor).join("").length;
    field.setSelectionRange(at, at);
  }
  createEffect(session.commandLine, line => {
    show(line);
    if (line.text === filled) return;
    filled = null;
    setQuery(() => line.text);
    setPicked(() => -1);
  });

  function fill(text: string) {
    session.commitComposing();
    filled = text;
    session.editLine(text);
  }
  function step(by: 1 | -1) {
    const commands = matches();
    const at = Math.min(commands.length - 1, picked() + by);
    if (at < -1) return;
    setPicked(() => at);
    fill(at < 0 ? query() : commands[at]!);
  }

  function input() {
    const text = oneLine(field.value);
    if (session.held().ctrl || session.held().alt) {
      const edit = lineEdit(session.commandLine(), text, caret());
      if (edit && "Text" in edit && /^[\x20-\x7e]$/.test(edit.Text)) {
        session.compose(null);
        show(session.commandLine());
        void session.write({ Key: { key: edit.Text, ...session.takeHeld(), shift: false } });
        return;
      }
    }
    if (text !== field.value) field.value = text;
    setOpen(() => !!text && !keys());
    session.editLine(text, caret());
  }

  function submit() {
    if (!usable()) return;
    session.commitComposing();
    void session.write({ Key: { key: "Enter", ctrl: false, alt: false, shift: false } });
    setOpen(() => false);
  }

  function keydown(e: KeyboardEvent) {
    e.stopPropagation();
    if (ime.beforeKeyDown(e) || e.metaKey) return;
    const plain = !e.ctrlKey && !e.altKey && !e.shiftKey && !session.held().ctrl && !session.held().alt;
    if (plain && e.key === "Escape" && listed().length) {
      e.preventDefault();
      setOpen(() => false);
      return;
    }
    if (plain && (e.key === "ArrowUp" || e.key === "ArrowDown") && !keys()) {
      const up = e.key === "ArrowUp";
      if (listed().length || up && matches().length) {
        e.preventDefault();
        setOpen(() => true);
        step(up ? 1 : -1);
        return;
      }
    }
    const chord = (e.ctrlKey || e.altKey) && e.key.length === 1 && !e.getModifierState("AltGraph")
      && !(e.ctrlKey && (FIELD_CHORDS.includes(e.code) || e.code === "KeyC" && field.selectionStart !== field.selectionEnd));
    if (!chord && !SHELL_KEYS.includes(e.key) && !(EMPTY_KEYS.includes(e.key) && !field.value)) return;
    e.preventDefault();
    const held = session.takeHeld();
    if (e.key === "Tab") setOpen(() => false);
    void session.write({ Key: { key: e.key, ctrl: e.ctrlKey || held.ctrl, alt: e.altKey || held.alt, shift: e.shiftKey } });
  }

  createEffect(() => session.active() && listed().length > 0, shown => {
    if (shown) return holdBack(() => { setOpen(() => false); });
  });

  function toggleList() {
    // On a phone the list is for running a command without the keyboard: no field keeps it up.
    if (matchMedia(responsive.touch).matches) (document.activeElement as HTMLElement | null)?.blur();
    const show = !listed().length;
    if (show) {
      setQuery(() => "");
      setPicked(() => -1);
    }
    setOpen(() => show);
  }

  onSettled(() => {
    // The user put the field's cursor somewhere: the shell's goes there too.
    const moved = () => {
      if (document.activeElement !== field || ime.isComposing() || field.selectionStart !== field.selectionEnd) return;
      if (field.value === session.commandLine().text) session.editLine(field.value, caret());
    };
    document.addEventListener("selectionchange", moved);
    const outside = (e: PointerEvent) => { if (!bar.contains(e.target as Node)) setOpen(() => false); };
    document.addEventListener("pointerdown", outside, true);
    return () => {
      document.removeEventListener("selectionchange", moved);
      document.removeEventListener("pointerdown", outside, true);
      ime.dispose();
    };
  });

  return <div ref={bar} class={`${isCapsule() ? css.capsule : css.bar}${props.class ? " " + props.class : ""}`}>
    <Show when={listed().length}>
      <CommandList commands={listed()} picked={picked()} placement={props.placement} capsule={isCapsule()}
        onEdited={() => field.focus()}
        onPick={command => { fill(command); setOpen(() => false); }} />
    </Show>
    <Show when={keys() && !listed().length}>
      <KeyPanel id={props.tab + "-keys"} placement={props.placement} capsule={isCapsule()} />
    </Show>
    <form class={css.form} onSubmit={e => { e.preventDefault(); submit(); }}>
      {props.leading}
      <button type="button" class={css.toggle} aria-label="터미널 키" data-tip="터미널 키" disabled={!usable()}
        aria-expanded={keys() ? "true" : "false"} aria-controls={props.tab + "-keys"}
        onPointerDown={e => e.preventDefault()}
        onClick={() => { setKeys(on => !on); setOpen(() => false); }}><Keyboard aria-hidden="true" /></button>
      <div class={css.entry} ref={el => dropArea(el, "terminalCommand", {
        over: () => session.active() && usable() ? el.getBoundingClientRect() : null,
        drop: item => {
          if (!session.active() || !usable()) return;
          const quoted = /\s/.test(item.id) ? `"${item.id}"` : item.id;
          const cur = field.value;
          fill(cur + (cur && !/\s$/.test(cur) ? " " : "") + quoted);
          if (window.matchMedia(responsive.compact).matches) globalPreviews.hide();
          field.focus();
        },
      })}>
        <input ref={field} class={css.field} type="text" aria-label="명령어 입력" placeholder=">"
          disabled={!usable()} maxlength={4096} spellcheck={false} data-secret={session.secretInput() ? "" : undefined}
          autocapitalize="none" autocomplete="off" autocorrect="off" enterkeyhint="send"
          onClick={() => setOpen(() => !!field.value && !keys())}
          onKeyDown={keydown} onInput={input}
          onCompositionStart={() => { ime.start(); session.compose(() => ime.reset()); }}
          onCompositionEnd={() => { session.compose(null); ime.end(input, key => {
            if (key.key === "Enter") submit();
            else void session.write({ Key: key });
          }); }}
          onPaste={e => {
            const text = e.clipboardData?.getData("text/plain") ?? "";
            // Several lines are one paste for the shell, which knows what to do with them.
            if (!/[\r\n]/.test(text.trim())) return;
            e.preventDefault();
            void session.write({ Paste: text });
          }} />
        <Show when={typed()}>
          <button type="button" class={css.clear} aria-label="지우기" data-tip="지우기" tabindex={-1} disabled={!usable()}
            onPointerDown={e => e.preventDefault()}
            onClick={() => { setOpen(() => false); session.commitComposing(); session.editLine(""); }}><X aria-hidden="true" /></button>
        </Show>
      </div>
      <Show when={typed()} fallback={
        <button type="button" class={css.toggle} aria-label="최근 명령어" data-tip="최근 명령어"
          disabled={!usable() || !session.atPrompt()} aria-expanded={listed().length ? "true" : "false"}
          onPointerDown={e => e.preventDefault()}
          onClick={toggleList}><ChevronsLeftRightEllipsis aria-hidden="true" /></button>}>
        <button type="submit" class={css.send} aria-label="실행" data-tip="실행" disabled={!usable()}
          onPointerDown={e => e.preventDefault()}><ArrowUp aria-hidden="true" /></button>
      </Show>
    </form>
  </div>;
}
