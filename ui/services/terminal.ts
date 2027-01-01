import { invoke } from "@tauri-apps/api/core";
import { call, listen } from "./host";

// A terminal tab's shell: its screen as rows of styled runs, and what is typed into it.

export type Run = { text:string; width:number; fg:string; bg:string; style:number; link:string|null };
export type Row = { runs:Run[]; wrap:boolean };
export type Frame = {
  directory:string;
  /** Session line number of rows[0]; keeps counting as the scrollback drops old rows. */
  first:number;
  /** The shell shows its prompt with nothing typed (OSC 133). */
  shell_prompt:boolean;
  /** The last command ended with an error, as the shell said (OSC 133). */
  command_failed:boolean;
  /** What is typed now is hidden, as at a password prompt: not shown, not remembered, names nothing. */
  secret_input:boolean;
  /** What is typed at the prompt; null while no prompt shows or the line cannot be told. `cursor` counts characters. */
  command_line:{ text:string; cursor:number }|null;
  mouse_start:number|null; rows:Row[]; cursor:[number,number]|null; ended:boolean;
};
type Size = { cols:number; rows:number };
export type Input = { Text:string } | { Paste:string } | { Submit:string } |
  /** The shell's cursor goes `shift` characters right (left when negative), `erase` before it go, `text` comes in. */
  { Edit:{shift:number;erase:number;text:string} } |
  { Click:{x:number;y:number} } | { Wheel:{x:number;y:number;up:boolean} } | { Resize:Size } | { Key:{key:string; shift:boolean; ctrl:boolean; alt:boolean} };

/** Every session call names its tab: each terminal tab has its own shell. */
/** `account`: the key of the account whose agent CLI the shell signs in to (for typing its login there).
 * `shell`: this tab's own shell, by name or path ("": the one the computer picks); none: the settings' one. */
export const start = (tab:string, size:Size, directory:string|null, account?:string|null, shell?:string, env?:[string,string][]) =>
  call<void>("terminal_start",{tab,...size,directory,account:account??undefined,shell,env});
type TerminalUpdate = { revision:number; prefix:number; frame:Frame };
/** What a reader holding the frame of `revision` (0: none) lacks; null when it is still the screen. With `wait`,
 * a screen still the reader's is answered at the shell's next output, or null after a while without any. */
export const readFrame = (tab:string, revision:number, wait = false) =>
  call<TerminalUpdate|null>("terminal_frame",{tab,revision,wait});
/** True when the screen is still the one of `revision`: the tab may stop reading until `onWake` names it. */
export const rest = (tab:string, revision:number) => call<boolean>("terminal_rest",{tab,revision});
/** Calls `wake` with a resting tab's id at its shell's next output. Resolves to the unsubscribe. */
export const onWake = (wake:(tab:string)=>void) => listen<string>("terminal-wake",wake);
export const send = (tab:string, input:Input) => call<void>("terminal_input",{tab,input});
/** Running terminal summary for the sidebar: its shell name and last entered command. */
export type TerminalIdentity = { shell:string; last_command?:string };
export const terminalIdentities = (keys:string[]) =>
  call<Record<string, TerminalIdentity>>("terminal_identities",{keys});
export const onTerminalIdentityChanged = (listener:(tab:string)=>void) =>
  listen<string>("terminal-identity-changed",listener);
export type PreviewKind = "text" | "image" | "dir" | "model" | "spreadsheet" | "pdf";
export type SpreadsheetData = { sheetNames:string[]; sheetName:string; rows:string[][]; truncated:boolean };
export type SourcePreview = {
  kind?:PreviewKind;
  path:string;
  line:number;
  column:number|null;
  text:string;
  mime?:string;
  sheet?:SpreadsheetData;
  /** Names the text read, for writing an edit of it; absent when it can only be shown. */
  revision?:string;
};
export const openTarget = (tab:string, target:string) => call<SourcePreview|null>("terminal_link",{tab,target});
/** Dropped paths quoted for the shell the tab was started with (`shell` as in `start`), space separated, ending in a space. */
export const dropText = (paths:string[], shell?:string) => invoke<string>("terminal_drop_text",{paths,shell});
