import { createSignal } from "solid-js";
import { webSync, type WebBounds, type WebTab } from "../../../services/web";

// How the native webviews should stand, whole. Every change sends all of it, and the desktop
// (app/src/browser.rs) brings the webviews there: nothing here waits on one, or asks after it.

/** This load of the app: the desktop closes what an earlier one left. */
const page = "p" + Math.random().toString(36).slice(2);
let revision = 0;
/** Each web tab shown so far. `url` is where it was sent, or last reported moving to. */
const tabs = new Map<string, WebTab>();

let queued = false;
function sync() {
  if (queued) return;
  queued = true;
  queueMicrotask(() => {
    queued = false;
    void webSync(page, ++revision, [...tabs.values()]).catch(problem => console.error("web tabs", problem));
  });
}

/** Shows webview `id` on `url` at `bounds`: sent to `url` only when it is not there already. */
export function placeWeb(id: string, url: string, bounds: WebBounds) {
  const at = tabs.get(id);
  tabs.set(id, { id, url, visit: at ? at.visit + (at.url === url ? 0 : 1) : 1, bounds, visible: true });
  sync();
}
function change(id: string, to: Partial<WebTab>) {
  const at = tabs.get(id);
  if (!at) return;
  tabs.set(id, { ...at, ...to });
  sync();
}
export const moveWeb = (id: string, bounds: WebBounds) => change(id, { bounds });
export const hideWeb = (id: string) => change(id, { visible: false });
/** The page moved by itself; the address it is on now. */
export function webMoved(id: string, url: string) {
  const at = tabs.get(id);
  if (at) tabs.set(id, { ...at, url });
}
export function closeWeb(id: string) {
  if (tabs.delete(id)) sync();
}

// A native webview draws over the page, so it hides while a dialog or menu is open anywhere.
/** True while a dialog or menu is open over the app. */
const [overlaid, setCovered] = createSignal(false);
export { overlaid };
/** Passive tooltips must not hide the page. Menus and interactive tips need to receive clicks. */
const cover = () => setCovered(() => !!document.querySelector("dialog[open], :popover-open:not([role=tooltip]), :popover-open[data-interactive=yes], [role=menu]:not([popover])"));

/** Starts watching for dialogs and menus. Once, as the stage comes up: it writes a signal, which a view reading
 * `overlaid` may not do. */
export function watchOverlays() {
  new MutationObserver(cover).observe(document.body, { subtree: true, childList: true, attributes: true, attributeFilter: ["open", "data-interactive"] });
  // A popover opens and closes without an attribute change; its toggle event does not bubble.
  document.addEventListener("toggle", cover, true);
  cover();
}
