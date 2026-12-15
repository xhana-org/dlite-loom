import { invoke } from "@tauri-apps/api/core";
import { call } from "./host";

/** A tab is one terminal session; its id is the session key. */
export type Tab = { id:string; name:string; parent?:string; folded?:boolean };
/** A workspace is a working folder (null: home) with its own tabs. */
export type WorkspaceEntry = { id:string; name:string; folder:string|null; collapsed:boolean; tabs:Tab[]; active:string|null };
export type Layout = { workspaces:WorkspaceEntry[]; active:string|null };

/** The saved sidebar (the starter layout on first run). */
export const loadLayout = () => call<[number,Layout]>("workspace_layout");
/** Saves the sidebar and returns it as the backend kept it. */
export const saveLayout = (layout:Layout, revision:number) => call<number>("save_workspace_layout",{layout,revision});
/** A picked folder as [path, display name]. */
export const pickNativeFolder = () => invoke<[string,string]|null>("workspace_pick_folder");

export type Folder = [path:string, name:string];
export type FolderPage = { current:Folder|null; parent:string|null; entries:Folder[]; more:boolean };
export const hostFolders = (path:string|null, offset:number) => call<FolderPage>("host_folders",{path,offset});
