import { call, listen } from "./host";

/** The backend (core/policy) owns the keys, their defaults and limits; this mirrors their names and types. */
export type SettingValues = {
  /** The language the user works in: the shipped preset written in it is the one a new pipeline starts from. */
  "language": string;
  "appearance.textSize": number;
  "appearance.highContrast": boolean;
  "appearance.reduceMotion": boolean;
  "chat.historyLines": number;
  "chat.showInputTokens": boolean;
  "chat.showOutputTokens": boolean;
  "chat.showCacheHit": boolean;
  "chat.showTimestamp": boolean;
  "chat.foldThought": boolean;
  "chat.foldRead": boolean;
  "chat.foldSearch": boolean;
  "chat.foldEdit": boolean;
  "chat.foldExecute": boolean;
  "chat.foldOther": boolean;
  "links.webInBrowser": boolean;
  "usage.showUsed": boolean;
  "usage.autoPoll": boolean;
  "usage.activePollMinutes": number;
  "usage.idlePollMinutes": number;
  "terminal.rows": number;
  "terminal.fontSize": number;
  "terminal.lineHeight": number;
  "notifications.quotaReset": boolean;
  "notifications.taskComplete": boolean;
  "notifications.waitingOnUser": boolean;
  "notifications.quietHours": boolean;
  "notifications.quietStart": number;
  "notifications.quietEnd": number;
  "notifications.tzOffset": number;
  /** The permission mode each agent's sessions open in, by agent key: a value of that agent's own `mode` option; "" is the agent's own. */
  "agents.permissionMode": Record<string, string>;
  /** Where each agent's adapter runs, by agent key: a runtime key (`native`, `wsl`); "" is native. */
  "agents.runtime": Record<string, string>;
};
export type SettingKey = keyof SettingValues;
export type CountRule = { key:SettingKey; kind:"count"; min:number; max:number; default:number };
export type ToggleRule = { key:SettingKey; kind:"toggle"; default:boolean };
export type ChoiceRule = { key:SettingKey; kind:"choice"; choices:string[]; default:string };
/** A word per agent key: one of `choices`, any word when it is empty. A save names only the agents it changes; the backend keeps the rest. */
export type PerAgentRule = { key:SettingKey; kind:"perAgent"; choices:string[]; default:Record<string, string> };
export type SettingRule = CountRule|ToggleRule|ChoiceRule|PerAgentRule;
export type SettingsView = {
  values:SettingValues;
  keys:SettingRule[];
  /** settings.json couldn't be used, so defaults are shown; saving writes a new file. */
  problem:"FORMAT"|"READ"|null;
};

export const loadSettings = () => call<SettingsView>("settings");
/** Saves changed keys and returns everything as the backend kept it (counts pulled within limits). */
export const saveSettings = (changes:Partial<SettingValues>) => call<SettingsView>("save_settings",{changes});
export const onSettingsChanged = (heard:(view:SettingsView)=>void) =>
  listen<SettingsView>("settings-changed",heard);
