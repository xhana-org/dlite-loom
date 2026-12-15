import { invoke } from "@tauri-apps/api/core";
import { call, listen } from "./host";
import type { Choice } from "./agents";

export type Run = { text:string; width:number; fg:string; bg:string; style:number; link:string|null };
export type Row = { runs:Run[]; wrap:boolean; aligned:boolean };
/** What a chat entry is, decided by the backend: never worked out from rows here. */
export type EntryKind = "user"|"agent"|"fold"|"note"|"status";
export type Block = { start:number; end:number; heading_end:number; percent:number|null; entry:EntryKind|null;
  /** For an input block: the submission it echoes, numbered in send order for the session. */
  turn:number|null;
  /** The submission whose turn the block is in (the echo above it), for asking what that turn did. */
  owner:number|null; submission:string|null;
  kind:"input"|"prompt"|"progress"|"note"|"gap"|"flow"|"stack"|"fixed"|"surface"|"status"|"choice" };
export type Activity = {
  line:number|null;
  state:"choice"|"idle"|"ended"|"surface"|"prompt"|"editing"|"progress"|"group"|"output";
  percent:number|null;
};
export type Frame = {
  binary_choice:boolean;
  /** Session line number of rows[0]; keeps counting as the scrollback drops old rows. */
  first:number;
  agent:Choice|null; agent_wait:AgentWait|null; agent_known:AgentKnown; startup_menu:number|null; shell_prompt:boolean; unsent:Unsent|null; mouse_start:number|null; reports:{count:number; sending:boolean; backup:string|null; interrupted:boolean}; activity:Activity; rows:Row[]; blocks:Block[]; cursor:[number,number]|null; ended:boolean };
type Size = { cols:number; rows:number };
/** Where something sent to the agent came from: Enter in the terminal, the chat composer, or the app itself. */
export type Origin = "terminal"|"chat"|"engine";
/** One entry of a frozen turn: its own rows; a fold's first `heading` rows are its summary. */
export type Entry = { kind:EntryKind; shape:Block["kind"]; turn:number|null; line:number; rows:Row[]; heading:number;
  input:{origin:Origin; text:string}|null };
/** A tool call the agent logged: its input as written and what came back (cut short), if anything yet. */
export type Call = { name:string; detail:string; output:string|null };
/** A turn frozen out of the terminal: classified once, never changed. */
export type Turn = { id:number; seq:number|null; entries:Entry[] };
export type ChatCursor = { epoch:number; turn:number|null; tail:number };
/** Frozen turns the reader lacks and the live tail (a frame of the blocks not frozen) if it changed. */
export type ChatView = { history:{ epoch:number; first:number; turns:Turn[] }; seq:number; tail:Frame|null; interaction?:Frame };
/** Why a model or effort picked in chat has not reached the running agent yet. */
export type AgentWait = "applying"|"busy"|"draft";
/** Which parts of the running agent's model and effort are known; the rest show as unknown. */
export type AgentKnown = { model:boolean; effort:boolean };
/** Prompts sent in chat that never reached the agent; `seq` grows with every new batch. */
export type Unsent = { seq:number; texts:string[] };
export type Input = { StartupKey:{revision:number;key:string} } | "SendReports" | "DismissBackup" | "Expand" | { QueueReport:string } | { Text:string } | { Paste:string } | { Submit:string } | { Switch:Choice } | { Launch:Choice } |
  { ChatClick:{y:number;offset:number;text:string} } | { Click:{x:number;y:number} } | { Wheel:{x:number;y:number;up:boolean} } | { Resize:Size } | { Key:{key:string; shift:boolean; ctrl:boolean; alt:boolean} };

/** Every session call names its tab: each sidebar tab has its own shell. */
export const start = (tab:string, size:Size, directory:string|null) => call<boolean>("terminal_start",{tab,...size,directory});
type TerminalUpdate = { revision:number; prefix:number; frame:Frame };
export const readFrame = (tab:string, revision:number) =>
  call<TerminalUpdate|null>("terminal_frame",{tab,chat:false,revision});
/** The chat: a reader keeps the turns it got and sends back its cursor. */
export const readChat = (tab:string, cursor:ChatCursor) => call<ChatView|null>("terminal_chat",{tab,cursor});
/** What submission `turn` led the running agent to do, from its own log; null when it keeps none or the submission is not in it. */
export const readActivity = (tab:string, turn:number) => call<Call[]|null>("terminal_activity",{tab,turn});
/** True when nothing waits to be read: the tab may stop reading until `onWake` names it. */
export const rest = (tab:string) => call<boolean>("terminal_rest",{tab});
/** Calls `wake` with a resting tab's id at its shell's next output. Resolves to the unsubscribe. */
export const onWake = (wake:(tab:string)=>void) => listen<string>("terminal-wake",wake);
export const send = (tab:string, input:Input) => call<void>("terminal_input",{tab,input});
/** Ends a closed tab's shell. */
export const close = (tab:string) => call<void>("terminal_close",{tab});
export type SourcePreview = { path:string; line:number; column:number|null; text:string };
export const openTarget = (tab:string, target:string) => call<SourcePreview|null>("terminal_link",{tab,target});
/** Dropped paths quoted for the local shell, space separated, ending in a space. */
export const dropText = (paths:string[]) => invoke<string>("terminal_drop_text",{paths});
/** Saves a picked file (base64) into the project's `.loom/attachments`; its path quoted like `dropText`. */
export const attach = (directory:string, name:string, data:string) => call<string>("terminal_attach",{directory,name,data});
