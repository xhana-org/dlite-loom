import { invoke } from "@tauri-apps/api/core";
import { call } from "./host";

/** A tab is one terminal session; its id is the session key. */
export type Tab = { id:string; name:string; parent?:string; folded?:boolean };
/** A workspace is a working folder (null: home) with its own tabs. */
export type WorkspaceEntry = { id:string; name:string; folder:string|null; collapsed:boolean; tabs:Tab[]; active:string|null };
export type Layout = { workspaces:WorkspaceEntry[]; active:string|null };

/** The saved sidebar (the starter layout on first run). */
export const loadLayout = () => call<Layout>("workspace_layout");
/** Saves the sidebar and returns it as the backend kept it. */
export const saveLayout = (layout:Layout) => call<Layout>("save_workspace_layout",{layout});
/** A picked folder as [path, display name]. */
export const pickWorkspaceFolder = () => invoke<[string,string]|null>("workspace_pick_folder");
