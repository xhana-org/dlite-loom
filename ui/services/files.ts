import { invoke } from "@tauri-apps/api/core";
import { call } from "./host";
import type { Project } from "./bake";
import type { SourcePreview } from "./terminal";

/** A path picked in a folder tab or typed in the address bar, read for preview; a relative one from `base`. */
export const previewPath = (path:string, base:string|null) => call<SourcePreview|null>("file_preview",{path,base});
export const renameEntry = (path:string, newName:string) => call<string>("fs_rename",{path,new_name:newName});
export const deleteEntry = (path:string) => call<void>("fs_delete",{path});
export const pasteEntry = (source:string, destDir:string, cut:boolean) => call<string>("fs_paste",{source,dest_dir:destDir,cut});

export type FileData = {
  project: Project;
  positions: Record<string, { x: number; y: number }>;
  serial: number;
};
export type Target = { token: string; path: string };
export const openProject = () =>
  invoke<(Target & { data: FileData }) | null>("open_project");
export const saveProject = (token: string | null, data: FileData) =>
  invoke<Target | null>("save_project", { token, data });

export type Layout = Pick<FileData, "positions"> & {baseline: FileData["positions"]};
export const loadLayout = (key:string) => call<[number,Layout | null]>("load_layout",{key});
export const saveLayout = (key:string, layout:Layout | null, revision:number) => call<number>("save_layout",{key,layout,revision});
export const loadPreset = (key:string) => call<[number,FileData | null]>("load_preset",{key});
export const savePreset = (key:string, preset:FileData | null, revision:number) => call<number>("save_preset",{key,preset,revision});

export const defaultMessageDirectory = () => call<string>("default_message_directory");
