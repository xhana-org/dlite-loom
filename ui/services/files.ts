import { invoke } from "@tauri-apps/api/core";
import { call } from "./host";
import type { Doc, Kind, Preset } from "./bake";
import type { SourcePreview } from "./terminal";

/** A path picked in a folder tab or typed in the address bar, read for preview; a relative one from `base`. */
export const previewPath = (path:string, base:string|null) => call<SourcePreview|null>("file_preview",{path,base}, "extended");
export const renameEntry = (path:string, newName:string) => call<string>("fs_rename",{path,new_name:newName});
export const deleteEntry = (path:string) => call<void>("fs_delete",{path});
export const pasteEntry = (source:string, destDir:string, cut:boolean) => call<string>("fs_paste",{source,dest_dir:destDir,cut}, "extended");

/** A preset the user picks by its `.loom`, read with its nodes as a copy (desktop only); null when cancelled. */
export const importProject = () => invoke<Preset | null>("import_project");
/** Writes a copy of the preset as a folder `name` in one the user picks (desktop only); its path, or null when cancelled. */
export const exportProject = (name: string, data: Preset) => invoke<string | null>("export_project", { name, data });
/** A node on its own: its kind, a name for it and what the preset would hold. */
export type LooseNode = { kind: Kind; id: string; node: unknown };
/** A node's `.toml` the user picks (desktop only); null when cancelled. */
export const importNode = () => invoke<LooseNode | null>("import_node");
/** Writes node `path` to a `.toml` of its own (desktop only); its path, or null when cancelled. */
export const exportNode = (data: Preset, path: string) => invoke<string | null>("export_node", { data, path });

/** Preset `key` as it is stored, with the revision a save names. */
export const loadPreset = (key:string) => call<[number,Preset]>("load_preset",{key});
/** Stores the preset, which agents read once the user next talks to one; answers the new revision and the nodes that reach
 * agents untranslated. */
export const savePreset = (key:string, preset:Preset, revision:number) => call<[number,string[]]>("save_preset",{key,preset,revision});
/** Keeps a new preset. */
export const createPreset = (key:string, preset:Preset) => call<number>("create_preset",{key,preset});

/** The pipeline the app ships with: the shipped preset in the language set in settings. */
export const defaultPreset = () => call<Preset>("default_preset");
/** Every command the app comes with, in its own words: what a new command list starts from. */
export const shippedCommands = () => call<Record<string, Doc>>("shipped_commands");

export const defaultMessageDirectory = () => call<string>("default_message_directory");
