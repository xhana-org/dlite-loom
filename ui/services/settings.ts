import { invoke } from "@tauri-apps/api/core";
import { listen } from "@tauri-apps/api/event";

/** The backend (core/policy) owns the keys, their defaults and limits; this mirrors their names and types. */
export type SettingValues = {
  "appearance.largeText": boolean;
  "appearance.highContrast": boolean;
  "appearance.reduceMotion": boolean;
  "chat.historyLines": number;
  "usage.showUsed": boolean;
  "terminal.columns": number;
  "terminal.rows": number;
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

export const loadSettings = () => invoke<SettingsView>("settings");
/** Saves changed keys and returns everything as the backend kept it (counts pulled within limits). */
export const saveSettings = (changes:Partial<SettingValues>) => invoke<SettingsView>("save_settings",{changes});
export const onSettingsChanged = (heard:(view:SettingsView)=>void) =>
  listen<SettingsView>("settings-changed",event=>heard(event.payload));
