import type { JSX } from "@solidjs/web";
import "./Dropdown.css";

type DropdownProps = Omit<JSX.IntrinsicElements["select"], "multiple" | "size"> & {
  "data-dropdown"?: "field" | "quiet" | "inline";
};

/** A single native selection. The caller supplies its reactive options and change handler. */
export function Dropdown(props: DropdownProps) {
  return <select {...props} data-dropdown={props["data-dropdown"] ?? "field"}/>;
}
