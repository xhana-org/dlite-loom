import { createSignal } from "solid-js";
import { native } from "../../../services/external";
import { loadSettings, onSettingsChanged, saveSettings, type SettingKey, type SettingValues, type SettingsView } from "../../../services/settings";

/** Values until the backend answers, and in the browser preview. No limits: those come only from the backend. */
const PREVIEW:SettingsView = { values:{"appearance.largeText":false,"appearance.highContrast":false,"appearance.reduceMotion":false,"chat.historyLines":5000,"usage.showUsed":false,"terminal.columns":120,"terminal.rows":40}, keys:[], problem:null };
if (!native) {
  for (const key of ["appearance.largeText","appearance.highContrast","appearance.reduceMotion"] as const)
    PREVIEW.keys.push({key,kind:"toggle",default:PREVIEW.values[key]});
}
const [view,setView] = createSignal<SettingsView>(PREVIEW);
let started = false;

/** Reads settings once and follows every later change (from this window's saves or the backend). */
export function startSettings() {
  if(started||!native)return;
  started = true;
  loadSettings().then(next=>setView(()=>next)).catch(console.error);
  void onSettingsChanged(next=>setView(()=>next));
}

export const settingsView = view;
export const setting = <K extends SettingKey>(key:K):SettingValues[K] => view().values[key];

/** Shows the new value at once, then takes what the backend kept; on failure goes back to the saved values. */
export async function changeSetting<K extends SettingKey>(key:K, value:SettingValues[K]) {
  setView(current=>({...current,values:{...current.values,[key]:value}}));
  if(!native)return;
  try{
    const kept = await saveSettings({[key]:value} as Partial<SettingValues>);
    setView(()=>kept);
  }catch(error){
    loadSettings().then(next=>setView(()=>next)).catch(console.error);
    throw error;
  }
}
