import { call, listen, type Host } from "./host";
import type { SourcePreview } from "./terminal";

// Agent sessions (ACP), one per agent tab. Shapes mirror modules/agent_session; tool calls,
// plans and non-text blocks are the Agent Client Protocol's own JSON.

/** A turn's entry. `tool.call` holds the protocol's tool call fields (title, kind, status, content, locations, rawInput, rawOutput). */
export type AgentEntry =
  | { kind:"user"; text:string; files?:string[]; origin?:Origin }
  | { kind:"message"; text:string }
  | { kind:"thought"; text:string }
  | { kind:"content"; from:"user"|"agent"|"thought"; block:Record<string, unknown> }
  | { kind:"tool"; id:string; call:ToolCall; target?:ToolTarget }
  | { kind:"plan"; entries:PlanEntry[] }
  /** The agent's own session could not be resumed: a new one began here, without the turns above. */
  | { kind:"new_session" }
  /** `stop: null`: cut off (the agent's process ended, the app quit) before the agent finished. */
  | { kind:"end"; stop:StopReason|null; usage?:TurnUsage; took_ms?:number; at_ms?:number };

export type StopReason = "end_turn"|"max_tokens"|"max_turn_requests"|"refusal"|"cancelled";
export type TurnUsage = { total:number; input:number; output:number; thought:number|null; cached_read:number|null; cached_write:number|null };
export type ToolStatus = "pending"|"in_progress"|"completed"|"failed";
export type ToolContent =
  | { type:"content"; content:{ type:string; text?:string; [key:string]:unknown } }
  | { type:"diff"; path:string; oldText?:string|null; newText:string }
  | { type:"terminal"; terminalId:string };
export type ToolTarget =
  | { scope:"doc"; ids:string[] }
  | { scope:"message"; rel:string }
  | { scope:"workspace_path"; rel:string };
export type ToolCall = {
  title?:string; kind?:string; status?:ToolStatus; name?:string;
  content?:ToolContent[]; locations?:{ path:string; line?:number }[];
  rawInput?:unknown; rawOutput?:unknown;
};
export type PlanEntry = { content:string; priority?:string; status?:"pending"|"in_progress"|"completed" };

/** A frozen turn (one prompt and its answer), or the one in progress. `seq` is null for a turn not opened by a prompt. */
export type Turn = { id:number; seq:number|null; entries:AgentEntry[] };
export type ChatTextCursor = { index:number; kind:"message"|"thought"; bytes:number };
export type ChatCursor = { epoch:number; turn:number|null; tail:number };

export type State = "starting"|"idle"|"running"|"awaiting_permission"|"cancelling"|"ended";
export type OptionValue = string|boolean;
/** `efforts`: on a model, the efforts it takes as its agent said while on it (empty: none); absent until the agent has been on it. */
export type Choice = { value:string; name:string; description?:string; custom?:boolean; efforts?:Choice[] };
/** A session setting. `category` says what it is (`model`, `thought_level`, `mode`, `speed`, …) whatever its id. */
export type ConfigOption = { id:string; name:string; description?:string; category?:string; current:OptionValue; choices?:Choice[]; excluded?:string[] };
export type Command = { name:string; description:string; hint?:string };
export type PermissionKind = "allow_once"|"allow_always"|"reject_once"|"reject_always";
export type PermissionAsk = { request:number; tool:ToolCall; choices:{ id:string; name:string; kind:PermissionKind }[] };
/** Questions the agent put to the user (`xhana askuser`), in steps; the user may always write their own answer. */
export type Questionnaire = { id:string; steps:QuestionStep[] };
/** `choice`: what it asks, why the agent leans, and its options, the first recommended; the user may write their own.
 * `model`: the model a seat of `role` opens on, `models` being those its model node holds; the answer is one key, of any model. */
export type QuestionStep =
  | { kind:"choice"; question:string; why?:string; options?:string[] }
  | { kind:"model"; role:string; models?:string[]; recommend?:string; why?:string };
/** Why the session failed. `missing`: its adapter is not installed. */
export type AgentProblem =
  | "missing"
  | "ended"
  | { signed_out:string }
  | { refused:string }
  | { rate_limited:{ resets_at:number|null; window:string|null } }
  | { failed:string };
export type Metrics = {
  context:[used:number, size:number]|null; cost:[amount:number, currency:string]|null; last:TurnUsage|null;
  sent_ms:number|null; answered_ms:number|null; took_ms:number|null;
};
export type Status = {
  /** `account`: the account its agent signs in with (0: the agent's own). */
  agent:string; account:number; directory:string; state:State; error:AgentProblem|null;
  capabilities:{ load_session:boolean; delete_session:boolean; session_options:boolean; image:boolean; embedded_context:boolean }|null;
  /** After reopening: whether the agent's own session came back. */
  resumed:boolean|null;
  /** Unix seconds when a rate-limited prompt is scheduled to auto-retry. */
  scheduled_at:number|null;
  title:string|null;
  options:ConfigOption[]; commands:Command[]; permissions:PermissionAsk[]; questions:Questionnaire[];
  /** The group's worker seats with something waiting on the user: a root shows them as its own. */
  workers:SeatAsks[];
  /** Where the session sits among the agents that talk; null for a session on its own. */
  role:string|null; address:string|null;
  queued:Waiting[]; unsent:{ seq:number; prompts:Waiting[] }; metrics:Metrics;
};
/** A worker seat's permission requests and questionnaires, shown with its group's root. */
export type SeatAsks = { tab:string; role:string; address:string; permissions:PermissionAsk[]; questions:Questionnaire[] };
/** What the sidebar shows of a session without reading it: working, waiting on the user (it or a worker of its group), its last answer. */
export type Activity = { busy:boolean; waiting:boolean; answered_ms:number|null };
/** Who sent a prompt: the user (no origin) or their answer to the agent's questions, or another agent's seat asking, answering, or running the agent's own command (`/compact`). */
export type Origin = { kind:"user" } | { kind:"answer"; question:string } | { kind:"request"; from:string } | { kind:"response"; from:string } | { kind:"command"; from:string } | { kind:"notice"; from:string } | { kind:"resume" };
/** A prompt waiting in the queue, or handed back unsent. */
export type Waiting = { text:string; origin?:Origin };
/** The role a session plays in a preset's group; `group` is the group's root agent tab. */
export type Seat = { preset:string; role:string; group:string };
/** One read: frozen turns past the cursor, the turn in progress and the status when they changed. */
export type Reading = {
  history:{ epoch:number; first:number; turns:Turn[] }; seq:number; tail:Turn|null; status:Status|null;
  patch?: {
    base:number; id:number; len:number; entries:[number,AgentEntry][];
    append?: [ChatTextCursor, string];
  };
};

/** An agent on the connected host.
 * `install`: the line that installs it, null for one the user added; `updates`: whether the same line brings an installed one up to date;
 * `updated`: when the app last ran it, in Unix milliseconds. `custom`: the user added it and can take it away. `on`: the user has it in use (`acp.json`).
 * `mode`: the mode its sessions open in, null for the one it starts in by itself.
 * `accounts`: its accounts by number, its own (0) first; `login`: what signs in to one, typed in a terminal pointed at it, null when it can have only its own. */
export type AgentInfo = { key:string; name:string; installed:boolean; install:string|null; updates:boolean; updated:number|null; custom:boolean; on:boolean; mode:string|null;
  accounts:number[]; login:string|null };
/** The agent's own rules file (on the desktop), whether it already lets `xhana` run without asking, and the rule
 * the app adds there on the user's yes. */
export type XhanaRule = { present:boolean; file:string; rule:string };
/** What the user last used: models, newest first, and the role last started with (`standalone` for none; null before the first start). */
export type LastUsed = { models:ModelKey[]; role:string|null };
/** Why an installed agent cannot be used as it is, as it last said. */
export type Trouble = "signed_out" | "failed";
/** A way an agent lets the user sign in. */
export type SignIn = { id:string; name:string; description:string|null };
/** A program to install before an agent: the line that does it (null: none for this computer), and the maker's page. */
export type Need = { name:string; line:string|null; page:string };
/** The agents the app starts, each one's settings as its last session reported them, whether each deletes its own
 * sessions as its last connection said (absent: not connected to yet), the rules file of each that keeps one,
 * and what the user last used. `troubles`: the installed ones that did not open a session, and `sign_ins` how each of them signs in; `needs`: what the others wait for. */
export type Registry = { agents:AgentInfo[]; troubles:Record<string, Trouble>; sign_ins:Record<string, SignIn[]>; needs:Record<string, Need>; options:Record<string, ConfigOption[]>; deletes:Record<string, boolean>;
  rules:Record<string, XhanaRule>; launch_switches?:Record<string, Record<string, boolean>>; last_used:LastUsed };
/** A setting for a new session: `option` is an option's id, or its category (`model`, `thought_level`). */
export type Setting = { option:string; value:OptionValue };
export type Prompt = { text:string; files:string[] };

export const loadRegistry = () => call<Registry>("agent_registry");
/** A model key as a seat would open on it, read by agent_session: no parts when the app does not run
 * the agent or the model is empty; `offered` when the agent lists them as it last reported. */
export type ModelKey = { key:string; agent?:string; model?:string; effort?:string; offered:boolean };
export const modelKeys = (keys:string[]) => call<ModelKey[]>("model_keys",{keys});
/** The model to open on for a role that prefers `keys` (none: any role); null with nothing to go by. */
export const modelPick = (keys:string[]) => call<ModelKey|null>("model_pick",{keys});
export const refreshAgentOptions = (agent?:string, directory?:string|null) =>
  call<Registry>("agent_refresh_options",{agent:agent||undefined,directory:directory??undefined},"extended");
export const onRegistryChanged = (changed:()=>void) => listen<unknown>("agent-registry-changed",changed);
/** On the user's yes: adds the rule that lets `xhana` run without asking to the agent's rules file. */
export const allowXhana = (agent:string) => call<Registry>("agent_allow_xhana",{agent});
export const forgetChoice = (agent:string, id:string, value:string) => call<Registry>("agent_forget_choice",{agent,id,value});
/** An agent of the ACP registry, added or not. `here`: the user has installed it already.
 * `page`: where to get it, for one that nothing fetches (null: it is fetched as it connects). */
export type ListedAgent = { key:string; name:string; page:string|null; here:boolean; need:Need|null };
/** What the host keeps of the ACP registry: each agent's icon (SVG, by key), and the agents it lists besides the built-in ones. */
export type AgentCatalog = { icons:Record<string,string>; listed:ListedAgent[] };
export const loadCatalog = () => call<AgentCatalog>("agent_catalog");
/** Reads the ACP registry again. */
export const refreshCatalog = () => call<void>("agent_catalog_refresh");
export const onCatalogChanged = (changed:()=>void) => listen<unknown>("agent-catalog-changed",changed);
/** Has the app start an agent from now on: one the registry lists, or any by the command line that starts it. Resolves to its key. */
export const addAgent = (which:{ listed:string } | { line:string }) => call<string>("agent_add",which);
/** Signs in to the agent by one of its ways: resolves once the user is through it (on the desktop), or to what to type in a terminal for it. */
export const signInAgent = (agent:string, way:string) => call<{ command:string; env:[string,string][] }|null>("agent_sign_in",{agent,way},"extended");
export const removeAgent = (agent:string) => call<void>("agent_remove",{agent});
/** Changes what the user decides of an agent (`acp.json`); what is left out stays. */
export const setAgent = (agent:string, change:{ enabled?:boolean; mode?:string }) => call<Registry>("agent_set",{agent,...change});
/** The agent's install line ran to its end. */
export const agentInstalled = (agent:string) => call<Registry>("agent_installed",{agent});
/** Asks `agent` for a model by its ID as typed. Resolves to the model it says it is on, offered from then on;
 * rejects with the agent's refusal (an `AgentProblem`), and nothing is kept. */
export const tryModel = (agent:string, model:string) => call<string>("agent_try_model",{agent,model});
/** One more account of `agent`, a folder of its own still to sign in to. Resolves to its key. */
export const addAccount = (agent:string) => call<string>("account_add",{agent});
/** Removes an account and the sign-in kept for it. Refused with `IN_USE` while a session is on it. */
export const removeAccount = (account:string) => call<Registry>("account_remove",{account});
/** The tab's session goes on with account `account` of its agent (0: its own), once its running turn ends. */
export const switchAccount = (tab:string, account:number) => call<void>("agent_switch_account",{tab,account});
/** A new conversation in the tab with `agent`, in `directory` (the home folder when null); settings apply before the first prompt.
 * With a seat, its first prompt starts with the preset's skill entry, the role and the session's address. */
export const startAgent = (tab:string, agent:string, directory:string|null, settings:Setting[], seat:Seat|null) =>
  call<void>("agent_start",{tab,agent,directory,settings,seat});
/** Attach stored turns without starting the adapter. */
export const openAgentHistory = (tab:string) => call<boolean>("agent_open_history",{tab});
export const prepareAgent = (tab:string) => call<void>("agent_prepare",{tab});
/** Explicitly reconnect an ended agent. */
export const resumeAgent = (tab:string) => call<boolean>("agent_resume",{tab});
export const sendPrompt = (tab:string, prompt:Prompt) => call<void>("agent_prompt",{tab,prompt});
export const cancelTurn = (tab:string) => call<void>("agent_cancel",{tab});
/** Answers a permission request with a choice's id, or declines it (null). */
export const answerPermission = (tab:string, request:number, choice:string|null) => call<void>("agent_permission",{tab,request,choice});
/** Answers the agent's questionnaire, one answer per step, or cancels it without messaging the agent (null). */
export const answerQuestions = (tab:string, question:string, answers:string[]|null) => call<void>("agent_answer",{tab,question,answers});
export const setOption = (tab:string, id:string, value:OptionValue) => call<void>("agent_set_config",{tab,id,value});
export const followAgent = (tab:string) => call<void>("agent_follow", { tab });
export const unfollowAgent = (tab:string) => call<void>("agent_unfollow", { tab });
/** A tab's session published a change; `step` is what a reader that read up to `seq` `base` lacks, when the host has it. */
export type ChatChange = { tab:string; base?:number; step?:Reading };
export const onChatChanged = (changed:(change:ChatChange)=>void) => listen<ChatChange>("agent-chat-changed", changed);
export const readAgent = (tab:string, cursor:ChatCursor, window: {
  live?: number; text?: ChatTextCursor; before?: number;
}) => call<Reading|null>("agent_chat", { tab, cursor, window });
/** Saves a picked file (base64) into the project's `.dliteloom/attachments`; resolves to its path, to send with a prompt. */
export const attachFile = (directory:string | null, name:string, data:string) => call<string>("agent_attach",{directory,name,data});
/** Opens a link or file path from the tab's conversation: a web page in the browser (null), a file as a preview. */
export const openAgentLink = (tab:string, target:string) => call<SourcePreview|null>("agent_link",{tab,target});
/** Schedules the last rate-limited prompt to re-run automatically at `at_s` (Unix seconds). */
export const scheduleRetry = (tab:string, at_s:number) => call<void>("agent_schedule_retry",{tab,at_s});

/** A role a new chat can take a seat as, by its path (`roles.worker`). */
export type ChatRole = { key: string; models: string[] };
export type RuntimeIdentity = { id: string; platform: string };
export type SessionRef = { runtime: RuntimeIdentity; tab: string };
export type Membership = { owner: RuntimeIdentity; group: string; seat: string; role: string; address: string };
export type SessionIdentity = {
  agent: string | null; title: string | null; execution: SessionRef; membership: Membership | null;
  seat: (Seat & { address: string; execution: SessionRef }) | null;
};
/** The roles a new chat can take a seat as in preset `key`, by its save that passed, each with the keys of the models checked for it. */
export const chatRoles = (key: string) => call<ChatRole[]>("chat_roles", { key });

export function sessionSummaries({ call, listen }:Host) {
  const onActivityChanged = (changed:(change:{ tab:string; activity:Activity })=>void) => listen<{ tab:string; activity:Activity }>("agent-activity-changed",changed);
  const onAgentIdentityChanged = (changed:(tab:string)=>void) => listen<string>("agent-identity-changed",changed);
  const agentIdentities = (keys:string[]) => call<Record<string, SessionIdentity>>("agent_identities",{keys});
  const agentActivities = (keys:string[]) => call<Record<string, Activity>>("agent_activities",{keys});
  return { onActivityChanged, onAgentIdentityChanged, agentIdentities, agentActivities };
}
