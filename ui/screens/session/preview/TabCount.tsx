import * as css from "./TabCount.css";

/** Compact: how many tabs are open, as a button. */
export function TabCount(props: { count: number; label: string; small?: boolean; onClick: () => void }) {
  return <button type="button" class={css.count} data-small={props.small ? "" : undefined} aria-label={props.label} onClick={() => props.onClick()}>
    <span>{props.count}</span>
  </button>;
}
