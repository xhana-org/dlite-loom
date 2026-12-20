import { responsive } from "../tokens/responsive";
import { createProjection, createSignal } from "solid-js";
import { loadSettings as fetchSettings, onSettingsChanged, saveSettings, type SettingsView } from "../../services/settings";
import type { SettingKey, SettingValues } from "../settingsCatalog";

type View = SettingsView<SettingValues>;
/** The host sends every key of its `KEYS`; the catalog names their types. */
const typed = (view:SettingsView) => view as View;
const loadSettings = () => fetchSettings().then(typed);

/** Set before the main shell mounts: the app waits for `startSettings`, so every reader sees the host's values.
 * `sent` is what the host sent last, whole; `view` takes it in key by key, so a reader of one key re-runs only when that key changes. */
const [sent,setView] = createSignal<View>({ values:{} as SettingValues, keys:[], problem:null });
const view = createProjection(() => sent(), { values:{} as SettingValues, keys:[], problem:null }, { key:null });
let ready: Promise<void> | null = null;

/** Reads settings once (again while the host is unreachable) and follows every later change;
 * resolves once the host's values are in. */
export function startSettings(): Promise<void> {
  ready ??= new Promise(resolve => {
    void onSettingsChanged(next=>{ setView(()=>typed(next)); resolve(); });
    const load = () => loadSettings().then(next=>{ setView(()=>next); resolve(); }, ()=>setTimeout(load, 1000));
    load();
  });
  return ready;
}

export const settingsView = () => view;
export const setting = <K extends SettingKey>(key:K):SettingValues[K] => view.values[key];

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
    const kept = await saveSettings({[key]:value});
    setView(()=>typed(kept));
  }catch(error){
    loadSettings().then(next=>setView(()=>next)).catch(console.error);
    throw error;
  }
}
