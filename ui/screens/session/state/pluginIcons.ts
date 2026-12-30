import { createSignal } from "solid-js";
import { listPlugins } from "../../../services/plugins";

const [icons, setIcons] = createSignal<Record<string, string>>({});
let fetched = false;

/** Replaces the cached plugin icon map from a `listPlugins()` response. */
export function syncPluginIcons(next?: Record<string, string>) {
  fetched = true;
  setIcons(() => next ?? {});
}

/** Lazily loads plugin icons once for the launcher home screen. */
export function ensurePluginIcons() {
  if (fetched) return;
  fetched = true;
  void listPlugins().then(
    catalog => setIcons(() => catalog.icons ?? {}),
    () => { fetched = false; },
  );
}

/** Returns the data URI of a plugin's optional `icon.{webp,png,svg}`, or null if absent. */
export function pluginIconOf(name: string): string | null {
  return icons()[name] ?? null;
}
