import * as css from "./PrismLoader.css";

/** Monochrome three-body prism orbit indicator shared by chat waiting and reconnect overlays. */
export function PrismLoader(props: { size?: "sm" | "lg"; label?: string; class?: string }) {
  return (
    <span
      class={props.class ? `${css.stage} ${props.class}` : css.stage}
      data-size={props.size === "lg" ? "lg" : undefined}
      role={props.label ? "status" : undefined}
      aria-label={props.label}
      aria-hidden={props.label ? undefined : "true"}
    >
      <span class={css.track}><span class={css.prism} /></span>
      <span class={css.track}><span class={css.prism} /></span>
      <span class={css.track}><span class={css.prism} /></span>
    </span>
  );
}
