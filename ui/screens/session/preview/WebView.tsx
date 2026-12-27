import ExternalLink from "@lucide/solid/icons/external-link";
import Globe from "@lucide/solid/icons/globe";
import { createEffect, Show } from "solid-js";
import { localDesktop } from "../../../services/host";
import { carried } from "../../../shared/interactions/drag";
import { composerSlot } from "../state/composerSlot";
import { sizes } from "../state/dockSizes";
import { arrangement } from "../state/views";
import { hideWeb, moveWeb, overlaid, placeWeb } from "../state/webViews";
import * as css from "./WebView.css";

/** A web view's page. The desktop lays a native webview over this box and keeps it on the box. A
 * remote device has no webview to lay, and most sites refuse to be framed, so it offers the page to
 * the device's own browser. */
export function WebView(props: { id: string; url: string; title: string; shown: boolean }) {
  let box!: HTMLDivElement;
  const bounds = () => { const r = box.getBoundingClientRect(); return { x: r.left, y: r.top, width: r.width, height: r.height }; };
  // It draws over the page, so it makes way for what is dragged across the stage too.
  const visible = () => props.shown && !overlaid() && !carried();

  if (localDesktop) {
    createEffect(() => [props.id, props.url, visible()] as const, ([id, url, show]) => {
      if (show) placeWeb(id, url, bounds());
      else hideWeb(id);
    });
    // The box also moves without a new size, as the panes around it change.
    createEffect(() => [props.id, visible(), arrangement(), JSON.stringify([sizes(), composerSlot()])] as const, ([id, show]) => {
      if (!show) return;
      const frame = requestAnimationFrame(() => { moveWeb(id, bounds()); });
      return () => cancelAnimationFrame(frame);
    });
    createEffect(() => [props.id, visible()] as const, ([id, show]) => {
      if (!show) return;
      const follow = () => { moveWeb(id, bounds()); };
      const observer = new ResizeObserver(follow);
      observer.observe(box);
      window.addEventListener("resize", follow);
      const page = box.closest("[data-page]");
      page?.addEventListener("transitionend", follow);
      return () => {
        observer.disconnect();
        window.removeEventListener("resize", follow);
        page?.removeEventListener("transitionend", follow);
      };
    });
    createEffect(() => props.id, id => {
      return () => { hideWeb(id); };
    });
  }

  return <div ref={box} class={css.box} data-web={localDesktop ? "" : undefined}>
    {/* The desktop's page lies over this; it shows while the page is hidden, as in a drag. */}
    <Show when={!localDesktop} fallback={
      <div class={css.away} aria-hidden="true"><Globe class={css.awayIcon} /><strong>{props.title}</strong></div>}>
      <div class={css.away}>
        <Globe class={css.awayIcon} aria-hidden="true" />
        <strong>{props.title}</strong>
        <small>{props.url}</small>
        <p>원격 접속에서는 웹 페이지를 앱 안에 표시하지 않습니다. 이 기기의 브라우저에서 여세요.</p>
        <button type="button" class={css.openAway} onClick={() => window.open(props.url, "_blank", "noopener,noreferrer")}>
          <ExternalLink aria-hidden="true" />브라우저에서 열기
        </button>
      </div>
    </Show>
  </div>;
}
