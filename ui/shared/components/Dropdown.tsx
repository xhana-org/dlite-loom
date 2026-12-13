import type { JSX } from "@solidjs/web";
import "./Dropdown.css";

type DropdownProps = Omit<JSX.IntrinsicElements["select"], "multiple" | "size"> & {
  "data-dropdown"?: "field" | "quiet" | "inline";
};

/** A single native selection. The caller supplies its reactive options and change handler. */
export function Dropdown(props: DropdownProps) {
  return <select {...props} data-dropdown={props["data-dropdown"] ?? "field"}/>;
}

/** The document editor owns its chip DOM outside Solid's render tree. */
export function editDropdown(host: HTMLElement, label: string, options: readonly string[],
  value: string, pick: (value:string)=>void, close: ()=>void) {
  const select = document.createElement("select");
  select.dataset.dropdown = "inline";
  select.setAttribute("aria-label",label);
  for (const option of options) select.add(new Option(option,option,false,option === value));
  select.onchange = () => {
    pick(select.value);
    select.blur();
  };
  select.onblur = close;
  host.replaceChildren(select);
  select.focus();
  try { select.showPicker?.(); } catch { select.focus(); }
}
