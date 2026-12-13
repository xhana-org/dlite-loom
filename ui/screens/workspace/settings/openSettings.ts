import { createSignal } from "solid-js";
import { native } from "../../../services/external";
import { closeDialog, openDialog } from "../interactions/dialog";
import { buildSettingsDialog } from "../interactions/dialogs";
import { changeSetting, settingsView } from "../state/settings";

const [failure,setFailure] = createSignal("");

/** The settings window (title bar gear). Values and limits follow state/settings as they change. */
export function openSettings() {
  setFailure(()=>"");
  openDialog("settings",()=>buildSettingsDialog({
    values:settingsView().values,
    rules:settingsView().keys,
    problem:settingsView().problem,
    native,
    failure:failure(),
    save:(key,value)=>{
      setFailure(()=>"");
      changeSetting(key,value as never).catch(()=>setFailure(()=>"저장하지 못했어요. 잠시 뒤 다시 해 주세요."));
    },
    close:()=>closeDialog("settings"),
  }));
}
