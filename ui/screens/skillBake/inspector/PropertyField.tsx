import ChevronDown from "@lucide/solid/icons/chevron-down";
import { Dropdown } from "../../../shared/components/Dropdown";
import { WheelPicker } from "../../../shared/components/WheelPicker";
import { responsive } from "../../../shared/tokens/responsive";
import { createSignal, For, onSettled, Show } from "solid-js";
import { properties, type FieldDefinition, type PropertyKind } from "../state/blocks";
import { work as w } from "../state/workspaceStore";
import * as css from "./PropertyField.css";

/** A node setting (`owner`'s path + `kind`, its key), or any other value given as `field` + `value` + `onChange`. */
export function PropertyField(props:{
  owner?:string;
  kind?:PropertyKind;
  field?:FieldDefinition;
  value?:string;
  hint?:string;
  onChange?:(value:string)=>void;
}) {
  const media = window.matchMedia(responsive.compact);
  const [compact, setCompact] = createSignal(media.matches);
  onSettled(() => {
    const sync = () => setCompact(() => media.matches);
    media.addEventListener("change", sync);
    return () => media.removeEventListener("change", sync);
  });

  const definition = (): FieldDefinition => props.field ?? properties[props.kind!];
  const value = () => {
    if (props.field) return props.value ?? "";
    const set = props.owner && props.kind ? w.settingOf(props.owner, props.kind) : undefined;
    return (typeof set === "string" && set) || definition().defaultValue || "";
  };
  const [manual, setManual] = createSignal(false);
  const custom = () => manual() || (!!value() && !definition().options.some(option => option === value()));
  const label = () => [definition().label, props.hint].filter(Boolean).join(" · ");
  let input: HTMLInputElement | undefined;

  const wheelOptions = () => {
    const def = definition();
    const list: { value: string; label: string }[] = [];
    if (def.optional) list.push({ value: "unset", label: "설정 안 함" });
    for (const option of def.options) {
      list.push({ value: option, label: def.display?.(option) ?? option });
    }
    list.push({ value: "", label: "직접입력" });
    return list;
  };
  const wheelValue = () => {
    if (custom()) return "";
    if (!value()) return "unset";
    return value();
  };
  const displayLabel = () => {
    const def = definition();
    if (custom()) return value() || "직접입력";
    if (!value()) return def.optional ? "설정 안 함" : "선택 안 함";
    return def.display?.(value()) ?? value();
  };

  function clear() {
    if (props.onChange) props.onChange("");
    else if (props.owner && props.kind) w.setting(props.owner, props.kind, undefined);
  }
  function save(next:string) {
    if (!next.trim() || next === value()) return;
    if (props.onChange) props.onChange(next);
    else if (props.owner && props.kind) w.setting(props.owner,props.kind,next);
  }
  function choose(next:string) {
    if (next === "unset") {
      setManual(() => false);
      clear();
      return;
    }
    setManual(() => next === "");
    if (next) save(next);
    else requestAnimationFrame(() => { input?.focus(); input?.select(); });
  }

  return <div class={css.property}>
    <span class={css.propertyName}>
      <span class={css.titleLine}><b>{definition().label}</b></span>
      <Show when={props.hint}><small>{props.hint}</small></Show>
    </span>
    <div class={css.propertyValue}>
      <Show when={compact()} fallback={
        <Dropdown data-dropdown="quiet" aria-label={label()} onChange={e => choose(e.currentTarget.value)}>
          <Show when={definition().optional} fallback={
            <Show when={!value() && !manual()}><option disabled selected value="unset">선택 안 함</option></Show>
          }>
            <option value="unset" selected={!value() && !manual()}>설정 안 함</option>
          </Show>
          <For each={definition().options}>{option =>
            <option value={option} selected={!custom() && value() === option}>{definition().display?.(option) ?? option}</option>}
          </For>
          <option value="" selected={custom()}>직접입력</option>
        </Dropdown>
      }>
        <WheelPicker
          title={definition().label}
          loop={false}
          columns={[{ label: definition().label, options: wheelOptions(), value: wheelValue() }]}
          trigger={open => (
            <button type="button" class={css.selectTrigger} aria-label={label()} aria-haspopup="dialog" onClick={open}>
              <span>{displayLabel()}</span>
              <ChevronDown aria-hidden="true"/>
            </button>
          )}
          confirm={([next]) => { if (next !== undefined) choose(next); }}
        />
      </Show>
      <Show when={custom()}>
        <input ref={el => {input = el;}} aria-label={label()+" 직접입력"}
          placeholder="직접입력" value={value()}
          onFocus={() => setManual(() => true)}
          onInput={e => save(e.currentTarget.value)}
          onBlur={e => {
            const text = e.currentTarget.value.trim();
            if (text) save(text);
            else if (definition().optional) clear();
            e.currentTarget.value = text || (definition().optional ? "" : value());
            if (!(e.relatedTarget instanceof HTMLSelectElement && e.currentTarget.parentElement?.contains(e.relatedTarget))) setManual(() => false);
          }}
          onKeyDown={e => {
            if (!e.isComposing && e.key === "Enter") e.currentTarget.blur();
          }}/>
      </Show>
    </div>
  </div>;
}
