import { responsive } from "../../../shared/tokens/responsive";
import { createSignal } from "solid-js";
import { loadSettings, onSettingsChanged, saveSettings, type SettingKey, type SettingValues, type SettingsView } from "../../../services/settings";

/** Values until the host answers. No limits: those come only from the host. */
const PREVIEW:SettingsView = { values:{"appearance.textSize":1,"appearance.highContrast":false,"appearance.reduceMotion":false,"chat.historyLines":5000,"usage.showUsed":false,"terminal.columns":120,"terminal.rows":40,"terminal.fontSize":14,"terminal.lineHeight":160}, keys:[], problem:null };
const [view,setView] = createSignal<SettingsView>(PREVIEW);
let started = false;

/** Reads settings once and follows every later change (from this window's saves or the backend). */
export function startSettings() {
  if(started)return;
  started = true;
  loadSettings().then(next=>setView(()=>next)).catch(console.error);
  void onSettingsChanged(next=>setView(()=>next));
}

export const settingsView = view;
export const setting = <K extends SettingKey>(key:K):SettingValues[K] => view().values[key];

export const shouldReduceMotion = () =>
  setting("appearance.reduceMotion") || window.matchMedia(responsive.reducedMotion).matches;

/** Shows the new value at once, then takes what the backend kept; on failure goes back to the saved values. */
export async function changeSetting<K extends SettingKey>(key:K, value:SettingValues[K]) {
  setView(current=>({...current,values:{...current.values,[key]:value}}));
  try{
    const kept = await saveSettings({[key]:value} as Partial<SettingValues>);
    setView(()=>kept);
  }catch(error){
    loadSettings().then(next=>setView(()=>next)).catch(console.error);
    throw error;
  }
}
