import { Show } from "solid-js";
import type { JSX } from "@solidjs/web";
import ChevronDown from "@lucide/solid/icons/chevron-down";
import { setAddingHost } from "../state/hostNavigation";
import { inStep } from "../tokens/startup";
import * as css from "./StartScreen.css";

/** The logo, the desktop it is waiting for, and why when it cannot be reached. */
export function StartScreen(props: { device?: string; choose?: () => void; caption?: string; retry?: () => void; children?: JSX.Element }) {
  return (
    <div class={css.screen} role="status" aria-label={props.caption ?? "불러오는 중"} onClick={() => props.retry?.()}>
      <div class={css.center}>
        {/* Under the webgate the logo is there already. */}
        <span class={[css.logo, { [css.enter]: !globalThis.loomWebgate }]} aria-hidden="true">
          <span ref={inStep} class={css.glow} />
        </span>
        <div class={css.below}>
          <Show when={props.device}>
            {name => <button type="button" class={css.device} disabled={!props.choose}
              onClick={event => { event.stopPropagation(); props.choose?.(); }}>
              <span class={css.name}>{name()}</span>
              <Show when={props.choose}><ChevronDown aria-hidden="true" /></Show>
            </button>}
          </Show>
          <Show when={props.caption}>{text => <p class={css.caption}>{text()}</p>}</Show>
          {props.children}
        </div>
      </div>
    </div>
  );
}

/** Opens the screen to add a desktop over the one this is on, named as the webgate names it. */
export function AddHost() {
  return <button type="button" class={css.press} onClick={event => { event.stopPropagation(); setAddingHost(() => true); }}>QR 촬영</button>;
}
