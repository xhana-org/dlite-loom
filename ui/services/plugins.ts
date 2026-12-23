import { call, listen, watchStatus } from "./host";

export type PluginCatalog = { directory: string; names: string[] };
type Snapshot = { revision: string; text: string };

export const listPlugins = () => call<PluginCatalog>("plugin_list");
export const pluginView = (name: string) => call<string>("plugin_view", { name });
/** A plugin's data file. `session`: whose values, when each session's agent writes its own. */
export type PluginSource = { name: string; file: string; session: string | null };
/** Tells this connection of the file's changes, once after each read of it. */
export const followPlugin = (source: PluginSource) => call<void>("plugin_follow", source);
export const unfollowPlugin = (source: PluginSource) => call<void>("plugin_unfollow", source);
/** The followed file as it is now; null while it is still at `revision`. */
export const pluginData = (source: PluginSource, revision?: string) =>
  call<Snapshot | null>("plugin_data", { ...source, revision });
export const onPluginChange = (changed: (source: PluginSource) => void) => listen("plugin-changed", changed);
export const onPluginLink = (changed: (open: boolean) => void) =>
  watchStatus(status => changed(status.link === "open"));

/** How a plugin's collector stands. `static`: it has none. `review`: its code or words for agents, by
 * this digest, were never approved on the host; `runs`: it has a collector. `code`: it ended by itself with this exit code. */
export type CollectorState =
  | { kind: "static" }
  | { kind: "review"; digest: string; runs: boolean }
  | { kind: "running" }
  | { kind: "stopped"; code: number | null };

/** Holds the plugin open on this connection, and starts its collector when nobody held it (unless `start` is false). */
export const openPlugin = (name: string, start: boolean) => call<CollectorState>("plugin_open", { name, start });
/** Lets go of the plugin; its collector ends with the last connection that held it. */
export const closePlugin = (name: string) => call<void>("plugin_close", { name });
/** Starts the collector, if there is one; `approve` is the digest the user approved. */
export const runPlugin = (name: string, approve?: string) => call<CollectorState>("plugin_run", { name, approve });
export const stopPlugin = (name: string) => call<CollectorState>("plugin_stop", { name });
/** What a reviewer is asked about the plugin: its folder and files. */
export const pluginReview = (name: string) => call<string>("plugin_review", { name });
export const onPluginState = (changed: (change: { name: string; state: CollectorState }) => void) =>
  listen("plugin-state", changed);
