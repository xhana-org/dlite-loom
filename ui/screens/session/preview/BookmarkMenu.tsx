import Star from "@lucide/solid/icons/star";
import StarOff from "@lucide/solid/icons/star-off";
import X from "@lucide/solid/icons/x";
import { createSignal, For, onSettled, Show } from "solid-js";
import type { Bookmarks } from "../../../services/bookmarks";
import { bookmarkKind, bookmarks, isBookmarked, removeBookmark, toggleBookmark } from "../state/bookmarks";
import * as css from "./BookmarkMenu.css";

/** The bookmarks under a tab's star: add or remove the tab's own address, and the web and local
 * lists to open from, one at a time. */
export function BookmarkMenu(props: {
  /** The tab's address and name; an empty address cannot be bookmarked. */
  address: string;
  title: string;
  /** The star's right edge and bottom, in the container's coordinates: the menu hangs from there,
   * kept inside the container. */
  at: { x: number; y: number };
  onOpen: (address: string) => void;
  close: () => void;
}) {
  let menu!: HTMLDivElement;
  const [kind, setKind] = createSignal<keyof Bookmarks>(props.address ? bookmarkKind(props.address) : "local");
  const marked = () => isBookmarked(props.address);

  onSettled(() => {
    const room = (menu.offsetParent as HTMLElement | null)?.clientWidth ?? window.innerWidth;
    menu.style.left = Math.max(8, Math.min(props.at.x - menu.offsetWidth, room - menu.offsetWidth - 8)) + "px";
    menu.style.top = props.at.y + "px";
    const outside = (e: PointerEvent) => { if (!menu.contains(e.target as Node)) props.close(); };
    const escape = (e: KeyboardEvent) => { if (e.key === "Escape") props.close(); };
    // The press that opened the menu is over before this listens.
    const timer = setTimeout(() => document.addEventListener("pointerdown", outside, true));
    document.addEventListener("keydown", escape);
    return () => {
      clearTimeout(timer);
      document.removeEventListener("pointerdown", outside, true);
      document.removeEventListener("keydown", escape);
    };
  });

  return <div ref={menu} class={css.menu} role="dialog" aria-label="북마크">
    <button type="button" class={css.toggle} disabled={!props.address}
      onClick={() => void toggleBookmark({ title: props.title, address: props.address })}>
      <Show when={marked()} fallback={<Star aria-hidden="true" />}><StarOff aria-hidden="true" /></Show>
      {marked() ? "현재 탭 제거" : "현재 탭 추가"}
    </button>
    <div class={css.kinds} role="tablist" aria-label="북마크 종류">
      <button type="button" class={css.kind} role="tab" aria-selected={kind() === "web" ? "true" : "false"}
        onClick={() => setKind(() => "web")}>웹</button>
      <button type="button" class={css.kind} role="tab" aria-selected={kind() === "local" ? "true" : "false"}
        onClick={() => setKind(() => "local")}>로컬</button>
    </div>
    <ul class={css.list}>
      <For each={bookmarks()[kind()]} fallback={<li class={css.empty}>북마크가 없습니다</li>}>{mark =>
        <li class={css.row}>
          <button type="button" class={css.open} data-tip={mark.address}
            onClick={() => { props.onOpen(mark.address); props.close(); }}>
            <strong>{mark.title}</strong>
            <small>{mark.address}</small>
          </button>
          <button type="button" class={css.remove} aria-label={mark.title + " 북마크 제거"}
            onClick={() => void removeBookmark(kind(), mark.address)}>
            <X aria-hidden="true" />
          </button>
        </li>}
      </For>
    </ul>
  </div>;
}
