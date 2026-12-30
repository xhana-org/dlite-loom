import { Show } from "solid-js";
import type { JSX } from "@solidjs/web";
import * as css from "./DocumentPage.css";

/** Shared meta field inside the top info section of every SkillBake document viewer. */
export function MetaField(props: {
  label: string;
  hint?: JSX.Element;
  children?: JSX.Element;
}) {
  return (
    <div class={css.metaField}>
      <div class={css.metaLabel}>
        <span>{props.label}</span>
        <Show when={props.hint}><span class={css.metaHint}>{props.hint}</span></Show>
      </div>
      {props.children}
    </div>
  );
}

/** Shared page frame for every SkillBake right-hand viewer (Role, Skill, Docs, Command, Model, Plugin). */
export function DocumentPage(props: {
  readPath?: string;
  error?: string;
  controls?: JSX.Element;
  info?: JSX.Element;
  /** Optional alternate view rendered above the hidden paper (e.g. baked preview or Docs source view). */
  alternate?: JSX.Element;
  hidePaper?: boolean;
  stackRef?: (el: HTMLDivElement) => void;
  overlay?: JSX.Element;
  children?: JSX.Element;
}) {
  return (
    <>
      <div class={[css.bar, css.docBar]}>
        <strong class={[css.grow, css.readPath]}>{props.readPath ?? ""}</strong>
        <Show when={props.error}><span role="alert" class={css.errorText}>{props.error}</span></Show>
        <Show when={props.controls}>
          <div class={css.barControls}>{props.controls}</div>
        </Show>
      </div>
      <div class={css.bodyWrap}>
        {props.alternate}
        <div hidden={props.hidePaper} class={css.paper}>
          <div class={css.stack} ref={props.stackRef}>
            <Show when={props.info}>
              <div class={css.pageInfo} role="group" aria-label="문서 정보">
                {props.info}
              </div>
            </Show>
            {props.children}
          </div>
        </div>
        {props.overlay}
      </div>
    </>
  );
}
