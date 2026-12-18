import { call, listen } from "./host";

/** The backend (core/policy) owns the keys, their defaults and limits; this mirrors their names and types. */
export type SettingValues = {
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
  "notifications.quietHours": boolean;
  "notifications.quietStart": number;
  "notifications.quietEnd": number;
  "notifications.tzOffset": number;
};
export type SettingKey = keyof SettingValues;
export type CountRule = { key:SettingKey; kind:"count"; min:number; max:number; default:number };
export type ToggleRule = { key:SettingKey; kind:"toggle"; default:boolean };
export type SettingRule = CountRule|ToggleRule;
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
