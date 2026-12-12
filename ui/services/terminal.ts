import { invoke } from "@tauri-apps/api/core";

export type Run = { text:string; width:number; fg:string; bg:string; style:number; link:string|null };
export type Row = { runs:Run[]; wrap:boolean };
export type Block = { start:number; end:number; heading_end:number; percent:number|null; kind:"input"|"prompt"|"progress"|"timing"|"gap"|"flow"|"stack"|"fixed"|"surface"|"status"|"choice" };
export type Activity = {
  line:number|null;
  state:"choice"|"idle"|"ended"|"surface"|"prompt"|"editing"|"progress"|"group"|"output";
  percent:number|null;
};
export type Frame = { text_output:boolean; mouse_start:number|null; reports:{count:number; sending:boolean; backup:string|null; interrupted:boolean}; activity:Activity; rows:Row[]; blocks:Block[]; cursor:[number,number]|null; ended:boolean };
type Size = { cols:number; rows:number };
export type Input = "SendReports" | "DismissBackup" | { QueueReport:string } | { Text:string } | { Paste:string } | { Submit:string } |
  { ChatClick:{y:number;offset:number;text:string} } | { Click:{x:number;y:number} } | { Resize:Size } | { Key:{key:string; shift:boolean; ctrl:boolean; alt:boolean} };

export const start = (size:Size) => invoke<boolean>("terminal_start",size);
export const readFrame = (chat:boolean) => invoke<Frame|null>("terminal_frame",{chat});
export const send = (input:Input) => invoke<void>("terminal_input",{input});
export type SourcePreview = { path:string; line:number; column:number|null; text:string };
export const openTarget = (target:string) => invoke<SourcePreview|null>("terminal_link",{target});
