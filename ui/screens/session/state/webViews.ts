import { createSignal } from "solid-js";
import { webBounds, webClose, webOpen, webShow, type WebBounds } from "../../../services/web";

/** The address each native webview is on, by its id: what it loaded or last reported moving to. */
const loaded = new Map<string, string>();

/** Shows webview `id` on `url` at `bounds`: made the first time, sent to `url` only when it is not there already. */
export function placeWeb(id: string, url: string, bounds: WebBounds) {
  if (loaded.get(id) === url) {
    void webBounds(id, bounds).then(() => webShow(id, true)).catch(() => {});
    return;
  }
  loaded.set(id, url);
  void webOpen(id, url, bounds).catch(problem => {
    loaded.delete(id);
    console.error("web tab", id, problem);
  });
}

export const moveWeb = (id: string, bounds: WebBounds) => { if (loaded.has(id)) void webBounds(id, bounds).catch(() => {}); };
export const hideWeb = (id: string) => { if (loaded.has(id)) void webShow(id, false).catch(() => {}); };
/** The page moved by itself; the address it is on now. */
export const webMoved = (id: string, url: string) => { if (loaded.has(id)) loaded.set(id, url); };
export function closeWeb(id: string) {
  if (!loaded.delete(id)) return;
  void webClose(id).catch(() => {});
}

// A native webview draws over the page, so it hides while a dialog or menu is open anywhere.
const [covered, setCovered] = createSignal(false);
let watching = false;
/** Passive tooltips must not hide the page. Menus and interactive tips need to receive clicks. */
const cover = () => setCovered(() => !!document.querySelector("dialog[open], :popover-open:not([role=tooltip]), :popover-open[data-interactive=yes], [role=menu]:not([popover])"));

/** True while a dialog or menu is open over the app. */
export function overlaid() {
  if (!watching && typeof MutationObserver === "function") {
    watching = true;
    new MutationObserver(cover).observe(document.body, { subtree: true, childList: true, attributes: true, attributeFilter: ["open", "data-interactive"] });
    // A popover opens and closes without an attribute change; its toggle event does not bubble.
    document.addEventListener("toggle", cover, true);
    cover();
  }
  return covered();
}
