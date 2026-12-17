import type { JSX } from "@solidjs/web";
import { createSignal, For, onSettled, Show } from "solid-js";
import ChevronDown from "@lucide/solid/icons/chevron-down";
import SlidersHorizontal from "@lucide/solid/icons/sliders-horizontal";
import { responsive } from "../tokens/responsive";
import { Dropdown } from "./Dropdown";
import { WheelPicker } from "./WheelPicker";
import * as css from "./CompactDropdown.css";

export function CompactDropdown(props: {
  label: string;
  options: readonly { value: string; label: string }[];
  value: string | undefined;
  disabled?: boolean;
  variant?: "field" | "quiet" | "inline";
  class?: string;
  icon?: JSX.Element;
  /** Optional icon for the WheelPicker header when different from (or absent on) the trigger. */
  sheetIcon?: JSX.Element;
  pick: (value: string) => void;
}) {
  const media = window.matchMedia(responsive.compact);
  const [compact, setCompact] = createSignal(media.matches);
  const selected = () => props.options.find(item => item.value === props.value);
  const disabled = () => !!props.disabled || !props.options.length;
  onSettled(() => {
    const resize = () => setCompact(() => media.matches);
    media.addEventListener("change", resize);
    return () => media.removeEventListener("change", resize);
  });

  const variant = () => props.variant ?? "field";
  const fieldClass = () => (props.class ? `${css.field} ${props.class}` : css.field);
  const triggerClass = () => (props.class ? `${css.trigger} ${props.class}` : css.trigger);

  const select = () => (
    <Dropdown class={fieldClass()} data-dropdown={variant()} data-has-icon={props.icon ? "" : undefined}
      aria-label={props.label} disabled={disabled()}
      onChange={e => props.pick(e.currentTarget.value)}>
      <For each={props.options} keyed={item => item.value}>{item =>
        <option value={item().value} selected={item().value === props.value}>{item().label}</option>}
      </For>
    </Dropdown>
  );

  return <Show when={compact()} fallback={
    <Show when={props.icon} fallback={select()}>
      <span class={css.withIcon}>
        {select()}
        <span class={css.icon} aria-hidden="true">{props.icon}</span>
      </span>
    </Show>
  }>
    <WheelPicker title={props.label} icon={props.sheetIcon ?? props.icon ?? <SlidersHorizontal aria-hidden="true"/>}
      loop={false} disabled={disabled()}
      columns={[{ label: props.label, options: props.options, value: props.value ?? "" }]}
      confirm={([next]) => { if (next !== undefined && next !== props.value) props.pick(next); }}
      trigger={open => (
        <button type="button" class={triggerClass()} data-dropdown={variant()} disabled={disabled()}
          aria-haspopup="dialog" aria-label={props.label + " · " + (selected()?.label ?? "선택")} onClick={open}>
          <Show when={props.icon}>
            <span class={css.inlineIcon} aria-hidden="true">{props.icon}</span>
          </Show>
          <span class={css.label}>{selected()?.label ?? "선택"}</span>
          <ChevronDown class={css.chevron} aria-hidden="true"/>
        </button>
      )} />
  </Show>;
}
