import { call, listen } from "./host";

// The backend (core/policy `KEYS`) owns the keys, their kinds, defaults and limits and sends them
// with the values; the screen's table (shared/settingsCatalog) names each key's value type.

export type CountRule = { key:string; kind:"count"; min:number; max:number; default:number };
export type ToggleRule = { key:string; kind:"toggle"; default:boolean };
export type ChoiceRule = { key:string; kind:"choice"; choices:string[]; default:string };
export type TextRule = { key:string; kind:"text"; max:number };
/** A word per agent key: one of `choices`, any word when it is empty. A save names only the agents it changes; the backend keeps the rest. */
export type PerAgentRule = { key:string; kind:"perAgent"; choices:string[]; default:Record<string, string> };
export type SettingRule = CountRule|ToggleRule|ChoiceRule|TextRule|PerAgentRule;
export type SettingsView<Values = Record<string, unknown>> = {
  /** Every key's value, flat by dotted key. */
  values:Values;
  keys:SettingRule[];
  /** settings.json couldn't be used, so defaults are shown; saving writes a new file. */
  problem:"FORMAT"|"READ"|null;
  acp_problem?: "FORMAT"|"READ"|"VALUE"|"ENV"|"COMMAND"|null;
};

export const loadSettings = () => call<SettingsView>("settings");
/** Saves changed keys and returns everything as the backend kept it (counts pulled within limits). */
export const saveSettings = (changes:Record<string, unknown>) => call<SettingsView>("save_settings",{changes});
export const onSettingsChanged = (heard:(view:SettingsView)=>void) =>
  listen<SettingsView>("settings-changed",heard);
