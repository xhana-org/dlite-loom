import { call } from "./host";

/** Provider, model and effort picked in chat. Empty model or effort leaves it to the CLI's own setting. */
export type Choice = { provider:string; model:string; effort:string };
export type Model = { id:string; efforts:string[]; custom:boolean; custom_efforts:string[] };
/** effort: the CLI takes an effort level; efforts: its levels for a model the list does not name. switch_*: a running session can change it with its own command. */
export type Provider = { key:string; name:string; custom:boolean; effort:boolean; efforts:string[]; switch_model:boolean; switch_effort:boolean; models:Model[] };
/** recent: choices agents were started with, most recent first. */
export type Catalog = { providers:Provider[]; recent:Choice[] };
/** A provider (no model) or a model for a provider, typed in by the user. */
export type Entry = { provider:string; model?:string|null; effort?:string };

export const loadCatalog = () => call<Catalog>("agent_catalog");
export const saveEntry = (entry:Entry, remove=false) => call<Catalog>("save_agent_entry",{entry,remove});
/** Puts a choice an agent was started with at the head of the recent list. */
export const saveChoice = (choice:Choice) => call<void>("save_agent_choice",{choice});
export const answered = (tab:string, choice:Choice, prompt:string) => call<boolean>("terminal_answered",{tab,choice,prompt});
/** Points CLAUDE.md and AGENTS.md at the worktree holding `folder` to the installed entry document. */
export const pointAgentEntry = (folder:string) => call<void>("agent_entry_point",{folder});
