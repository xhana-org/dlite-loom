import { call, listen, watchStatus } from "./host";

export type PluginCatalog = { directory: string; names: string[]; icons?: Record<string, string> };
/** What a plugin's view is opened with: its document (null: it has nothing to show) and the data files it gets and may save. */
export type PluginDocument = { html: string | null; data: string[] };
type Snapshot = { revision: string; text: string };

export const listPlugins = () => call<PluginCatalog>("plugin_list");
export const pluginView = (name: string) => call<PluginDocument>("plugin_view", { name });
/** A plugin's data file, and for whom, where each session or workspace has its own. */
export type PluginSource = { name: string; file: string; session: string | null; workspace: string | null };
/** Tells this connection of the file's changes, once after each read of it. */
export const followPlugin = (source: PluginSource) => call<void>("plugin_follow", source);
export const unfollowPlugin = (source: PluginSource) => call<void>("plugin_unfollow", source);
/** The followed file as it is now; null while it is still at `revision`. */
export const pluginData = (source: PluginSource, revision?: string) =>
  call<Snapshot | null>("plugin_data", { ...source, revision });
/** Keeps `text` as the whole of the file. */
export const savePluginData = (source: PluginSource, text: string) => call<void>("plugin_save", { ...source, text });
export const onPluginChange = (changed: (source: PluginSource) => void) => listen("plugin-changed", changed);
export const onPluginLink = (changed: (open: boolean) => void) =>
  watchStatus(status => changed(status.link === "open"));

/** A script of a plugin's and when it runs. `code`: it ended by itself with this exit code. `failed`: it could not start. */
export type PluginScript = { run: string; while: "view" | "placed" | "app" | "call"; running: boolean; code: number | null; failed: boolean };
/** How a plugin stands on the host. `known`: the user was told of it and let it run. `problem`: why its `plugin.toml` cannot be read. */
export type PluginState = { known: boolean; problem: string | null; scripts: PluginScript[] };

export const pluginState = (name: string) => call<PluginState>("plugin_state", { name });
/** Holds the plugin's view open on this connection. */
export const openPlugin = (name: string) => call<PluginState>("plugin_open", { name });
export const closePlugin = (name: string) => call<void>("plugin_close", { name });
/** Lets the plugin run, from here on, and starts what ended or was stopped. */
export const runPlugin = (name: string) => call<PluginState>("plugin_run", { name }, "extended");
export const stopPlugin = (name: string) => call<PluginState>("plugin_stop", { name });
/** What a reviewer is asked about the plugin: its folder and scripts. */
export const pluginReview = (name: string) => call<string>("plugin_review", { name });
export const onPluginState = (changed: (change: { name: string; state: PluginState }) => void) =>
  listen("plugin-state", changed);
