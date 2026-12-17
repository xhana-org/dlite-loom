import ExternalLink from "@lucide/solid/icons/external-link";
import Globe from "@lucide/solid/icons/globe";
import { createEffect, onSettled, Show } from "solid-js";
import { native } from "../../../services/native";
import { hideWeb, moveWeb, overlaid, placeWeb } from "../state/webViews";
import * as css from "./WebView.css";

/** A web tab's page. The desktop lays a native webview over this box and keeps it on the box. A
 * remote device has no webview to lay, and most sites refuse to be framed, so it offers the page to
 * the device's own browser. */
export function WebView(props: { id: string; url: string; title: string; shown: boolean }) {
  let box!: HTMLDivElement;
  const bounds = () => { const r = box.getBoundingClientRect(); return { x: r.left, y: r.top, width: r.width, height: r.height }; };
  const visible = () => props.shown && !overlaid();

  if (native) {
    createEffect(() => [props.url, visible()] as const, ([url, show]) => {
      if (show) placeWeb(props.id, url, bounds());
      else hideWeb(props.id);
    });
    onSettled(() => {
      const follow = () => { if (visible()) moveWeb(props.id, bounds()); };
      const observer = new ResizeObserver(follow);
      observer.observe(box);
      window.addEventListener("resize", follow);
      return () => {
        observer.disconnect();
        window.removeEventListener("resize", follow);
        hideWeb(props.id);
      };
    });
  }

  return <div ref={box} class={css.box}>
    <Show when={!native}>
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
