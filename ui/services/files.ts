import { invoke } from "@tauri-apps/api/core";
import { call } from "./host";
import type { Loom, Position } from "./bake";
import type { SourcePreview } from "./terminal";

/** A path picked in a folder tab or typed in the address bar, read for preview; a relative one from `base`. */
export const previewPath = (path:string, base:string|null) => call<SourcePreview|null>("file_preview",{path,base});
export const renameEntry = (path:string, newName:string) => call<string>("fs_rename",{path,new_name:newName});
export const deleteEntry = (path:string) => call<void>("fs_delete",{path});
export const pasteEntry = (source:string, destDir:string, cut:boolean) => call<string>("fs_paste",{source,dest_dir:destDir,cut});

/** A `.loom` file the user picks, read as a copy (desktop only); null when cancelled. */
export const importProject = () => invoke<Loom | null>("import_project");
/** Writes a copy of the loom to a `.loom` file the user picks (desktop only); its path, or null when cancelled. */
export const exportProject = (data: Loom) => invoke<string | null>("export_project", { data });

/** Where this device moved the loom's cards, by path, against the places the loom held when it looked. */
export type Positions = Record<string, Position>;
export type Layout = { positions: Positions; baseline: Positions };
export const loadLayout = (key:string) => call<[number,Layout | null]>("load_layout",{key});
export const saveLayout = (key:string, layout:Layout | null, revision:number) => call<number>("save_layout",{key,layout,revision});
/** Loom `key` as the editor goes on with it, with the revision a save names: its edits when some are not finished (then
 * true), else as last finished. */
export const loadPreset = (key:string) => call<[number,Loom,boolean]>("load_preset",{key});
/** Keeps the loom's edits, which no agent reads yet; answers the new revision, the nodes that would reach agents
 * untranslated (null: a bake with issues, which cannot be finished), and whether there are edits to finish. */
export const savePreset = (key:string, preset:Loom, revision:number) => call<[number,string[]|null,boolean]>("save_preset",{key,preset,revision});
/** Finishes the edits of loom `key`: agents read them from here on. With `as` they become a loom of their own instead. */
export const finishPreset = (key:string, revision:number, as:{ key:string; name:string }|null) =>
  call<number>("finish_preset",{key,revision,new:as});
/** Keeps a new loom, finished as it is. */
export const createPreset = (key:string, preset:Loom) => call<number>("create_preset",{key,preset});

/** The pipeline the app ships with: the shipped loom in the language set in settings. */
export const defaultPreset = () => call<Loom>("default_preset");
/** The command documents the app ships: they stay, only a user's own can be deleted. */
export const fixedDocs = () => call<string[]>("fixed_docs");

export const defaultMessageDirectory = () => call<string>("default_message_directory");
