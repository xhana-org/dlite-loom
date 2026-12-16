import { call, listen } from "./host";
import type { SourcePreview } from "./terminal";

// Agent sessions (ACP), one per agent tab. Shapes mirror modules/agent_session; tool calls,
// plans and non-text blocks are the Agent Client Protocol's own JSON.

/** A turn's entry. `tool.call` holds the protocol's tool call fields (title, kind, status, content, locations, rawInput, rawOutput). */
export type AgentEntry =
  | { kind:"user"; text:string; files?:string[] }
  | { kind:"message"; text:string }
  | { kind:"thought"; text:string }
  | { kind:"content"; from:"user"|"agent"|"thought"; block:Record<string, unknown> }
  | { kind:"tool"; id:string; call:ToolCall }
  | { kind:"plan"; entries:PlanEntry[] }
  /** The agent's own session could not be resumed: a new one began here, without the turns above. */
  | { kind:"new_session" }
  /** `stop: null`: cut off (the agent's process ended, the app quit) before the agent finished. */
  | { kind:"end"; stop:StopReason|null; usage?:TurnUsage; took_ms?:number };

export type StopReason = "end_turn"|"max_tokens"|"max_turn_requests"|"refusal"|"cancelled";
export type TurnUsage = { total:number; input:number; output:number; thought:number|null; cached_read:number|null; cached_write:number|null };
export type ToolStatus = "pending"|"in_progress"|"completed"|"failed";
export type ToolContent =
  | { type:"content"; content:{ type:string; text?:string; [key:string]:unknown } }
  | { type:"diff"; path:string; oldText?:string|null; newText:string }
  | { type:"terminal"; terminalId:string };
export type ToolCall = {
  title?:string; kind?:string; status?:ToolStatus; name?:string;
  content?:ToolContent[]; locations?:{ path:string; line?:number }[];
  rawInput?:unknown; rawOutput?:unknown;
};
export type PlanEntry = { content:string; priority?:string; status?:"pending"|"in_progress"|"completed" };

/** A frozen turn (one prompt and its answer), or the one in progress. `seq` is null for a turn not opened by a prompt. */
export type Turn = { id:number; seq:number|null; entries:AgentEntry[] };
export type ChatCursor = { epoch:number; turn:number|null; tail:number };

export type State = "starting"|"idle"|"running"|"awaiting_permission"|"cancelling"|"ended";
export type OptionValue = string|boolean;
export type Choice = { value:string; name:string; description?:string; custom?:boolean };
/** A session setting. `category` says what it is (`model`, `thought_level`, `mode`, `speed`, …) whatever its id. */
export type ConfigOption = { id:string; name:string; description?:string; category?:string; current:OptionValue; choices?:Choice[] };
export type Command = { name:string; description:string; hint?:string };
export type PermissionKind = "allow_once"|"allow_always"|"reject_once"|"reject_always";
export type PermissionAsk = { request:number; tool:ToolCall; choices:{ id:string; name:string; kind:PermissionKind }[] };
/** Why the session failed. `missing`: its adapter is not installed. */
export type AgentProblem = "missing"|"ended"|{ signed_out:string }|{ refused:string }|{ failed:string };
export type Metrics = {
  context:[used:number, size:number]|null; cost:[amount:number, currency:string]|null; last:TurnUsage|null;
  sent_ms:number|null; answered_ms:number|null; took_ms:number|null;
};
export type Status = {
  agent:string; directory:string; state:State; error:AgentProblem|null;
  capabilities:{ load_session:boolean; image:boolean; embedded_context:boolean }|null;
  /** After reopening: whether the agent's own session came back. */
  resumed:boolean|null; title:string|null;
  options:ConfigOption[]; commands:Command[]; permissions:PermissionAsk[];
  queued:string[]; unsent:{ seq:number; texts:string[] }; metrics:Metrics;
};
/** One read: frozen turns past the cursor, the turn in progress and the status when they changed. */
export type Reading = {
  history:{ epoch:number; first:number; turns:Turn[] }; seq:number; tail:Turn|null; status:Status|null;
};

/** An agent the app starts. `custom`: typed in by the user (an ACP adapter program). */
export type AgentInfo = { key:string; name:string; installed:boolean; install:string|null; custom:boolean };
/** The agents the app starts, and each one's settings as its last session reported them. */
export type Registry = { agents:AgentInfo[]; options:Record<string, ConfigOption[]> };
/** A setting for a new session: `option` is an option's id, or its category (`model`, `thought_level`). */
export type Setting = { option:string; value:OptionValue };
export type Prompt = { text:string; files:string[] };

export const loadRegistry = () => call<Registry>("agent_registry");
export const forgetChoice = (agent:string, id:string, value:string) => call<Registry>("agent_forget_choice",{agent,id,value});
/** A provider typed in: an ACP adapter program, started by its name. */
export const addAgent = (agent:string) => call<Registry>("agent_add",{agent});
/** A new conversation in the tab with `agent`, in `directory` (the home folder when null); settings apply before the first prompt. */
export const startAgent = (tab:string, agent:string, directory:string|null, settings:Setting[]) =>
  call<void>("agent_start",{tab,agent,directory,settings});
/** Brings the tab's session back after a restart, or reconnects an agent that ended. False: the tab has none. */
export const resumeAgent = (tab:string) => call<boolean>("agent_resume",{tab});
export const sendPrompt = (tab:string, prompt:Prompt) => call<void>("agent_prompt",{tab,prompt});
export const cancelTurn = (tab:string) => call<void>("agent_cancel",{tab});
/** Answers a permission request with a choice's id, or declines it (null). */
export const answerPermission = (tab:string, request:number, choice:string|null) => call<void>("agent_permission",{tab,request,choice});
export const setOption = (tab:string, id:string, value:OptionValue) => call<void>("agent_set_config",{tab,id,value});
export const readAgent = (tab:string, cursor:ChatCursor) => call<Reading|null>("agent_chat",{tab,cursor});
/** Saves a picked file (base64) into the project's `.loom/attachments`; resolves to its path, to send with a prompt. */
export const attachFile = (directory:string, name:string, data:string) => call<string>("agent_attach",{directory,name,data});
/** Opens a link or file path from the tab's conversation: a web page in the browser (null), a file as a preview. */
export const openAgentLink = (tab:string, target:string) => call<SourcePreview|null>("agent_link",{tab,target});
/** Ends a closed tab's agent and deletes its saved session. */
export const closeAgent = (tab:string) => call<void>("agent_close",{tab});
/** Calls `changed` with a tab's id when its agent session published something new. */
export const onAgentChanged = (changed:(tab:string)=>void) => listen<string>("agent-changed",changed);
/** Points CLAUDE.md and AGENTS.md at the worktree holding `folder` to the installed entry document. */
export const pointAgentEntry = (folder:string) => call<void>("agent_entry_point",{folder});
