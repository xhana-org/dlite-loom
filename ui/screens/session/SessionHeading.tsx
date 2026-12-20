import { onSettled } from "solid-js";
import type { JSX } from "@solidjs/web";
import { hostStatus } from "../../services/host";
import { responsive } from "../../shared/tokens/responsive";
import * as css from "./SessionHeading.css";

/** Keep the full line readable between the two floating controls. */
export function SessionHeading(props: { connected: boolean; children: JSX.Element }) {
  const online = () => hostStatus().link === "open" && props.connected;
  let viewport!: HTMLDivElement;
  let line!: HTMLDivElement;
  onSettled(() => {
    const reduced = matchMedia(responsive.reducedMotion);
    let motion: Animation | undefined;
    function measure() {
      motion?.cancel();
      const distance = line.scrollWidth - viewport.clientWidth;
      if (reduced.matches || !viewport.clientWidth || distance <= 0) return;
      const travel = distance / 24 * 1000;
      const duration = travel + 3000;
      const pause = 1500 / duration;
      motion = line.animate([
        { transform: "translateX(0)", offset: pause },
        { transform: "translateX(-" + distance + "px)", offset: 1 - pause },
        { transform: "translateX(-" + distance + "px)", offset: 1 },
      ], { duration, direction: "alternate", iterations: Infinity });
    }
    const observer = new ResizeObserver(measure);
    observer.observe(viewport);
    observer.observe(line);
    reduced.addEventListener("change", measure);
    return () => {
      observer.disconnect();
      reduced.removeEventListener("change", measure);
      motion?.cancel();
    };
  });
  return <header class={css.heading}>
    <span class={css.led} role="status" data-online={online() ? "yes" : "no"}
      aria-label={online() ? "연결됨" : "연결되지 않음"} />
    <div ref={viewport} class={css.viewport}>
      <div ref={line} class={css.line}>{props.children}</div>
    </div>
  </header>;
}
