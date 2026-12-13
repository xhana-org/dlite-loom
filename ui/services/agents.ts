import { invoke } from "@tauri-apps/api/core";

/** Provider, model and effort picked in chat. Empty model or effort leaves it to the CLI's own setting. */
export type Choice = { provider:string; model:string; effort:string };
export type Model = { id:string; efforts:string[]; custom:boolean; custom_efforts:string[] };
/** effort: the CLI takes an effort level; efforts: its levels for a model the list does not name. switch_*: a running session can change it with its own command. */
export type Provider = { key:string; name:string; custom:boolean; effort:boolean; efforts:string[]; switch_model:boolean; switch_effort:boolean; models:Model[] };
export type Catalog = { providers:Provider[]; choice:Choice|null };
/** A provider (no model) or a model for a provider, typed in by the user. */
export type Entry = { provider:string; model?:string|null; effort?:string };

export const loadCatalog = () => invoke<Catalog>("agent_catalog");
export const saveEntry = (entry:Entry, remove=false) => invoke<Catalog>("save_agent_entry",{entry,remove});
export const saveChoice = (choice:Choice|null) => invoke<void>("save_agent_choice",{choice});
export const answered = (tab:string, choice:Choice, prompt:string) => invoke<boolean>("terminal_answered",{tab,choice,prompt});
