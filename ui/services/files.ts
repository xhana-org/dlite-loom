import { invoke } from "@tauri-apps/api/core";
import { call } from "./host";
import type { Preset, Position } from "./bake";
import type { SourcePreview } from "./terminal";

/** A path picked in a folder tab or typed in the address bar, read for preview; a relative one from `base`. */
export const previewPath = (path:string, base:string|null) => call<SourcePreview|null>("file_preview",{path,base}, "extended");
export const renameEntry = (path:string, newName:string) => call<string>("fs_rename",{path,new_name:newName});
export const deleteEntry = (path:string) => call<void>("fs_delete",{path});
export const pasteEntry = (source:string, destDir:string, cut:boolean) => call<string>("fs_paste",{source,dest_dir:destDir,cut}, "extended");

/** A `.toml` file the user picks, read as a copy (desktop only); null when cancelled. */
export const importProject = () => invoke<Preset | null>("import_project");
/** Writes a copy of the preset to a `.toml` file the user picks (desktop only); its path, or null when cancelled. */
export const exportProject = (data: Preset) => invoke<string | null>("export_project", { data });

/** Where this device moved the preset's cards, by path, against the places the preset held when it looked. */
export type Positions = Record<string, Position>;
export type Layout = { positions: Positions; baseline: Positions };
export const loadLayout = (key:string) => call<[number,Layout | null]>("load_layout",{key});
export const saveLayout = (key:string, layout:Layout | null, revision:number) => call<number>("save_layout",{key,layout,revision});
/** Preset `key` as the editor goes on with it, with the revision a save names: its edits when some are not finished (then
 * true), else as last finished. */
export const loadPreset = (key:string) => call<[number,Preset,boolean]>("load_preset",{key});
/** Keeps the preset's edits, which no agent reads yet; answers the new revision, the nodes that would reach agents
 * untranslated (null: a bake with issues, which cannot be finished), and whether there are edits to finish. */
export const savePreset = (key:string, preset:Preset, revision:number) => call<[number,string[]|null,boolean]>("save_preset",{key,preset,revision});
/** Finishes the edits of preset `key`: agents read them from here on. With `as` they become a preset of their own instead. */
export const finishPreset = (key:string, revision:number, as:{ key:string; name:string }|null) =>
  call<number>("finish_preset",{key,revision,new:as});
/** Keeps a new preset, finished as it is. */
export const createPreset = (key:string, preset:Preset) => call<number>("create_preset",{key,preset});

/** The pipeline the app ships with: the shipped preset in the language set in settings. */
export const defaultPreset = () => call<Preset>("default_preset");
/** The command documents the app ships: they stay, only a user's own can be deleted. */
export const fixedDocs = () => call<string[]>("fixed_docs");

export const defaultMessageDirectory = () => call<string>("default_message_directory");
