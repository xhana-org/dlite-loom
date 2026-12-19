import { responsive } from "../tokens/responsive";
import { createSignal } from "solid-js";
import { loadSettings, onSettingsChanged, saveSettings, type SettingKey, type SettingValues, type SettingsView } from "../../services/settings";

const localTzOffset = () => Math.max(0, Math.min(1560, -new Date().getTimezoneOffset() + 720));
/** Values until the host answers. No limits: those come only from the host. */
const PREVIEW:SettingsView = { values:{"language":"ko","appearance.textSize":1,"appearance.highContrast":false,"appearance.reduceMotion":false,"chat.historyLines":20000,"chat.showInputTokens":true,"chat.showOutputTokens":true,"chat.showCacheHit":true,"chat.showTimestamp":false,"chat.foldThought":true,"chat.foldRead":true,"chat.foldSearch":true,"chat.foldEdit":true,"chat.foldExecute":true,"chat.foldOther":true,"links.webInBrowser":false,"usage.showUsed":false,"usage.autoPoll":true,"usage.activePollMinutes":2,"usage.idlePollMinutes":20,"terminal.rows":70,"terminal.fontSize":14,"terminal.lineHeight":160,"notifications.quotaReset":true,"notifications.taskComplete":false,"notifications.waitingOnUser":true,"notifications.quietHours":false,"notifications.quietStart":1320,"notifications.quietEnd":480,"notifications.tzOffset":localTzOffset(),"agents.permissionMode":{antigravity:"auto"},"agents.runtime":{}}, keys:[], problem:null };
const [view,setView] = createSignal<SettingsView>(PREVIEW);
let started = false;

/** Reads settings once and follows every later change (from this window's saves or the backend). */
export function startSettings() {
  if(started)return;
  started = true;
  loadSettings().then(next=>{
    setView(()=>next);
    const tz = localTzOffset();
    if(next.values["notifications.tzOffset"] !== tz){
      saveSettings({"notifications.tzOffset":tz}).then(saved=>setView(()=>saved)).catch(()=>{});
    }
  }).catch(console.error);
  void onSettingsChanged(next=>setView(()=>next));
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
