import { invoke } from "@tauri-apps/api/core";
import { activeHost, call } from "./host";

/** What a tab runs: an agent session (the default, also when absent) or a plain terminal. */
export type TabKind = "agent"|"terminal";
/** A tab is one agent session or one terminal; its id is the session key. Workers (`parent`) hang under an agent tab.
 * `number` tells a terminal from the others in its workspace; the first has none. */
export type Tab = { id:string; number?:number; kind?:TabKind; parent?:string; folded?:boolean };
/** A workspace is a working folder (null: home) with its own tabs. `name` is the folder's; empty when there is none to show.
 * `preset`: the key of the preset it names, set by `apply_preset` alone; what it follows is `presets`' to say. */
export type WorkspaceEntry = { id:string; name:string; folder:string|null; collapsed:boolean; tabs:Tab[]; active:string|null; preset?:string };
export type Layout = { workspaces:WorkspaceEntry[]; active:string|null; preset?:string };

/** The saved sidebar (the starter layout on first run). */
export const loadLayout = (host = activeHost) => host.call<[number,Layout]>("workspace_layout");
/** The host confirms the removed tabs and returns the committed revision. */
export const saveLayout = (layout:Layout, revision:number, removed:string[], deleteSessions:boolean) =>
  call<number>("save_workspace_layout",{layout,revision,removed,delete:deleteSessions});
/** A picked folder as [path, display name]. */
export const pickNativeFolder = () => invoke<[string,string]|null>("workspace_pick_folder");

export type Folder = [path:string, name:string];
export type FolderPage = { current:Folder|null; parent:string|null; entries:Folder[]; files?:Folder[]; more:boolean };
export const hostFolders = (path:string|null, offset:number, includeFiles=false) =>
  call<FolderPage>("host_folders",{path,offset,include_files:includeFiles});

/** Where a pinned view shows: above or below the chat or just above its composer (one each), or stacked in the right column. */
/** `footer`: the app's bottom bar, which every screen has. */
export type PaneSide = "header" | "footer" | "composer" | "sidebar_right";
/** Those around the chat. */
export type StageSide = Exclude<PaneSide, "footer">;
/** Where a pinned view sits: at one of those, or in the background, where nothing shows and its audience has it all the same. */
export type Side = PaneSide | "background";
export type Scope = "all" | { workspace: string } | { session: string };
/** Whom a pinned view is for: every session, those of a workspace, or one; of any role, or of one, by its path. `since`: when it
 * was put for one session; of a plugin's, the latest owns it. */
export type Audience = { scope: Scope; role?: string; since?: number };
/** A pinned view as the host keeps it for every device. `end`: in the footer, lined up to its right end. Off, it keeps its place and shows to none of its audience. */
export type KeptPin = Audience & { side: Side; on: boolean; weight: number; end?: boolean; view: { kind: string; name?: string; path?: string | null; url?: string } };
export const loadPins = () => call<[number, KeptPin[]]>("pins");
export const savePins = (pins: readonly KeptPin[], revision: number) => call<number>("save_pins", { pins, revision });
