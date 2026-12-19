import { responsive } from "../tokens/responsive";
import { createSignal } from "solid-js";
import { loadSettings, onSettingsChanged, saveSettings, type SettingKey, type SettingValues, type SettingsView } from "../../services/settings";

/** Set before the main shell mounts: the app waits for `startSettings`, so every reader sees the host's values. */
const [view,setView] = createSignal<SettingsView>(undefined as never);
let ready: Promise<void> | null = null;

/** Reads settings once (again while the host is unreachable) and follows every later change;
 * resolves once the host's values are in. */
export function startSettings(): Promise<void> {
  ready ??= new Promise(resolve => {
    void onSettingsChanged(next=>{ setView(()=>next); resolve(); });
    const load = () => loadSettings().then(next=>{ setView(()=>next); resolve(); }, ()=>setTimeout(load, 1000));
    load();
  });
  return ready;
}

export const settingsView = view;
export const setting = <K extends SettingKey>(key:K):SettingValues[K] => view().values[key];

export const shouldReduceMotion = () =>
  setting("appearance.reduceMotion") || window.matchMedia(responsive.reducedMotion).matches;

/** Shows the new value at once, then takes what the backend kept; on failure goes back to the saved values.
 * A per-agent value names only the agents it changes: the others stay as they are. */
export async function changeSetting<K extends SettingKey>(key:K, value:SettingValues[K]) {
  setView(current=>{
    const before = current.values[key];
    const shown = typeof value === "object" && typeof before === "object" ? {...before,...value} : value;
    return {...current,values:{...current.values,[key]:shown}};
  });
  try{
    const kept = await saveSettings({[key]:value} as Partial<SettingValues>);
    setView(()=>kept);
  }catch(error){
    loadSettings().then(next=>setView(()=>next)).catch(console.error);
    throw error;
  }
}
