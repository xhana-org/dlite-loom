import { Dropdown } from "../../../shared/components/Dropdown";
import { createSignal, For, Show } from "solid-js";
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
      setManual(false);
      clear();
      return;
    }
    setManual(next === "");
    if (next) save(next);
    else requestAnimationFrame(() => { input?.focus(); input?.select(); });
  }

  return <div class={css.property}>
    <span class={css.propertyName}>{definition().label}
      <Show when={props.hint}><small>{props.hint}</small></Show>
    </span>
    <div class={css.propertyValue}>
      <Dropdown aria-label={label()} onChange={e => choose(e.currentTarget.value)}>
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
      <Show when={custom()}>
        <input ref={el => {input = el;}} aria-label={label()+" 직접입력"}
          placeholder="직접입력" value={value()}
          onFocus={() => setManual(true)}
          onInput={e => save(e.currentTarget.value)}
          onBlur={e => {
            const text = e.currentTarget.value.trim();
            if (text) save(text);
            else if (definition().optional) clear();
            e.currentTarget.value = text || (definition().optional ? "" : value());
            if (!(e.relatedTarget instanceof HTMLSelectElement && e.currentTarget.parentElement?.contains(e.relatedTarget))) setManual(false);
          }}
          onKeyDown={e => {
            if (!e.isComposing && e.key === "Enter") e.currentTarget.blur();
          }}/>
      </Show>
    </div>
  </div>;
}
