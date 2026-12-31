import Pencil from "@lucide/solid/icons/pencil";
import Trash from "@lucide/solid/icons/trash";
import { createEffect, createSignal, For, onSettled, Show } from "solid-js";
import { forgetCommand, rewriteCommand } from "../state/commandHistory";
import { holdBack } from "../state/terminalBack";
import { oneLine } from "../state/commandLine";
import * as css from "./CommandList.css";

/** The remembered commands that fit what is typed, the best one nearest the input field. */
export function CommandList(props: {
  commands: readonly string[];
  /** The place in `commands` of the one the arrows are on; -1 for none. */
  picked: number;
  onPick: (command: string) => void;
  /** The user is done editing a command: the input field takes the keyboard again. */
  onEdited: () => void;
  placement?: "up" | "down";
  capsule?: boolean;
}) {
  let list!: HTMLUListElement;
  const [editing, setEditing] = createSignal<string | null>(null);

  createEffect(() => props.picked, at => {
    if (at >= 0) list.children[at]?.scrollIntoView({ block: "nearest" });
  });

  function finish(from: string, to: string | null) {
    setEditing(() => null);
    const next = to === null ? "" : oneLine(to).trim();
    if (next && next !== from) rewriteCommand(from, next);
  }

  return <ul ref={list} class={css.list} aria-label="최근 명령어" data-gesture=""
    data-placement={props.placement === "down" ? "down" : undefined}
    data-capsule={props.capsule ? "" : undefined}>
    <For each={props.commands}>{(command, index) =>
      <li class={css.row} data-picked={index() === props.picked ? "" : undefined}>
        <Show when={editing() !== command} fallback={
          <Editor command={command} onDone={(to, typed) => { finish(command, to); if (typed) props.onEdited(); }} />}>
          <div class={css.track}>
            {/* A press keeps the focus, and so a phone's keyboard, in the input field. */}
            <button type="button" class={css.command} tabindex={-1} title={command}
              onPointerDown={e => e.preventDefault()}
              onClick={() => props.onPick(command)}>{command}</button>
            <div class={css.actions}>
              <button type="button" class={css.action} tabindex={-1} aria-label={command + " 편집"} data-tip="편집"
                onPointerDown={e => e.preventDefault()}
                onClick={() => setEditing(() => command)}><Pencil aria-hidden="true" /></button>
              <button type="button" class={css.action} data-danger="" tabindex={-1} aria-label={command + " 삭제"} data-tip="삭제"
                onPointerDown={e => e.preventDefault()}
                onClick={() => forgetCommand(command)}><Trash aria-hidden="true" /></button>
            </div>
          </div>
        </Show>
      </li>
    }</For>
  </ul>;
}

/** The page growing by more than this (px) is a phone's keyboard going down. */
const KEYBOARD = 120;

/** One command being rewritten in its row. Enter and leaving it keep the text; Escape and a phone's
 * Back do not. */
function Editor(props: { command: string; onDone: (to: string | null, typed: boolean) => void }) {
  let input!: HTMLInputElement;
  let done = false;
  function end(to: string | null, typed: boolean) {
    if (done) return;
    done = true;
    props.onDone(to, typed);
  }
  onSettled(() => {
    input.focus();
    input.setSelectionRange(input.value.length, input.value.length);
    const cancel = () => end(null, false);
    // The first Back only takes the keyboard down and tells the page nothing but its new height.
    const view = window.visualViewport!;
    let { width, height } = view;
    const resized = () => {
      if (view.width === width && view.height - height > KEYBOARD) cancel();
      ({ width, height } = view);
    };
    view.addEventListener("resize", resized);
    const release = holdBack(cancel);
    return () => {
      view.removeEventListener("resize", resized);
      release();
    };
  });
  return <form class={css.edit} onSubmit={e => { e.preventDefault(); end(input.value, true); }}>
    <input ref={input} class={css.field} type="text" value={props.command} maxlength={4096} aria-label="명령어 편집"
      spellcheck={false} autocapitalize="none" autocomplete="off" autocorrect="off" enterkeyhint="done"
      onBlur={() => end(input.value, false)}
      onKeyDown={e => {
        e.stopPropagation();
        if (e.key !== "Escape" || e.isComposing) return;
        e.preventDefault();
        end(null, true);
      }} />
  </form>;
}
