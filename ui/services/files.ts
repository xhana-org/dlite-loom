import { invoke } from "@tauri-apps/api/core";
import { call } from "./host";
import type { Project } from "./bake";
import type { SourcePreview } from "./terminal";

/** A path picked in a folder tab or typed in the address bar, read for preview; a relative one from `base`. */
export const previewPath = (path:string, base:string|null) => call<SourcePreview|null>("file_preview",{path,base});
export const renameEntry = (path:string, newName:string) => call<string>("fs_rename",{path,new_name:newName});
export const deleteEntry = (path:string) => call<void>("fs_delete",{path});
export const pasteEntry = (source:string, destDir:string, cut:boolean) => call<string>("fs_paste",{source,dest_dir:destDir,cut});

/** A project as the editor and the host exchange it; a `.loom` file writes it in three sections. */
export type FileData = {
  project: Project;
  positions: Record<string, { x: number; y: number }>;
  serial: number;
};
/** A `.loom` file the user picks, read as a copy (desktop only); null when cancelled. */
export const importProject = () => invoke<FileData | null>("import_project");
/** Writes a copy of the project to a `.loom` file the user picks (desktop only); its path, or null when cancelled. */
export const exportProject = (data: FileData) => invoke<string | null>("export_project", { data });

export type Layout = Pick<FileData, "positions"> & {baseline: FileData["positions"]};
export const loadLayout = (key:string) => call<[number,Layout | null]>("load_layout",{key});
export const saveLayout = (key:string, layout:Layout | null, revision:number) => call<number>("save_layout",{key,layout,revision});
/** Loom `key` as it stands (its last save, else the shipped loom), with the revision a save names. */
export const loadPreset = (key:string) => call<[number,FileData]>("load_preset",{key});
/** Stores the preset; answers its new revision and, when agents read this save (a bake with issues they do not),
 * the nodes that reach them untranslated. */
export const savePreset = (key:string, preset:FileData, revision:number) => call<[number,string[]|null]>("save_preset",{key,preset,revision});

/** The pipeline the app ships with: the shipped preset in the language set in settings. */
export const defaultPreset = () => call<FileData>("default_preset");
/** The shared skill documents the app ships: they stay, only a user's own can be deleted. */
export const fixedDocs = () => call<string[]>("fixed_docs");

export const defaultMessageDirectory = () => call<string>("default_message_directory");
