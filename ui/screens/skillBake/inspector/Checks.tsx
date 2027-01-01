import { For, Show } from "solid-js";
import type { JSX } from "@solidjs/web";
import { work as w } from "../state/workspaceStore";
import * as css from "./Checks.css";

/** Documents the role can read, each with a box: checked, it reads it. A name opens the document. */
export function Checks(props: {
  label: string;
  /** What the documents' paths start with. */
  section: string;
  ids: readonly string[];
  checked: (id: string) => boolean;
  disabled?: boolean | ((id: string) => boolean);
  onCheck: (id: string, on: boolean) => void;
  /** What stands beside a name. */
  beside?: (id: string) => JSX.Element;
}) {
  const path = (id: string) => `${props.section}.${id}`;
  const isDisabled = (id: string) => typeof props.disabled === "function" ? props.disabled(id) : props.disabled;
  return (
    <ul class={css.list} aria-label={props.label}>
      <For each={props.ids}>{(id) => (
        <li class={css.item}>
          <input type="checkbox" aria-label={`${id} 읽기`} checked={props.checked(id)} disabled={isDisabled(id)}
            onChange={(e) => props.onCheck(id, e.currentTarget.checked)} />
          <button class={css.name} aria-current={w.state.session.page === path(id) ? "true" : "false"}
            onClick={() => w.openDoc(path(id))}>{id}</button>
          {props.beside?.(id)}
        </li>
      )}</For>
    </ul>
  );
}

/** A word on what a box stands for; nothing when there is none to say. */
export function Note(props: { text: string }) {
  return <Show when={props.text}><span class={css.note}>{props.text}</span></Show>;
}
