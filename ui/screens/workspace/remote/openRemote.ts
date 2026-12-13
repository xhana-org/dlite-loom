import { createSignal } from "solid-js";
import type { Scope } from "../../../services/host";
import {
  approveDevice, denyDevice, disableRemote, enableRemote, newPairingCode, pairingRequests, remoteDevices,
  remoteStatus, revokeDevice, watchRemote,
  type RemoteCode, type RemoteDevice, type RemoteRequest, type RemoteView,
} from "../../../services/remote";
import { closeDialog, openDialog, openedDialog } from "../interactions/dialog";
import { buildRemoteDialog } from "../interactions/dialogs";

const ID = "remote";
const [view,setView] = createSignal<RemoteView|null>(null);
const [code,setCode] = createSignal<RemoteCode|null>(null);
const [requests,setRequests] = createSignal<RemoteRequest[]>([]);
const [devices,setDevices] = createSignal<RemoteDevice[]>([]);
const [chosen,setChosen] = createSignal<Record<string,Scope>>({});
const [busy,setBusy] = createSignal(false);
const [failure,setFailure] = createSignal("");
const [now,setNow] = createSignal(Date.now());

const FAILED = "처리하지 못했어요. 잠시 뒤 다시 해 주세요.";
let clock: number|undefined;
let stop: (()=>void)|undefined;
const fail = () => setFailure(()=>FAILED);

async function refresh() {
  try {
    const [nextView,nextRequests,nextDevices] = await Promise.all([remoteStatus(),pairingRequests(),remoteDevices()]);
    setView(()=>nextView);
    setRequests(()=>nextRequests);
    setDevices(()=>nextDevices);
    if(!nextView.status.enabled)setCode(()=>null);
  } catch { fail(); }
}

async function toggle(on:boolean) {
  setBusy(()=>true);
  setFailure(()=>"");
  try { setView(await (on?enableRemote():disableRemote())); } catch { fail(); }
  finally { setBusy(()=>false); }
}

/** The remote access window (title bar, desktop only). Follows the host's "remote-changed". */
export function openRemote() {
  setFailure(()=>"");
  void refresh();
  clearInterval(clock);
  stop?.();
  void watchRemote(()=>void refresh()).then(unsubscribe=>{ stop = unsubscribe; });
  clock = window.setInterval(()=>{
    if(openedDialog()?.id!==ID){ clearInterval(clock); stop?.(); stop = undefined; return; }
    setNow(()=>Date.now());
  },15000);
  openDialog(ID,()=>buildRemoteDialog({
    view:view(), code:code(), requests:requests(), devices:devices(), chosen:chosen(),
    busy:busy(), failure:failure(), now:now(),
    toggle:on=>void toggle(on),
    copy:text=>void navigator.clipboard.writeText(text).catch(fail),
    newCode:()=>void newPairingCode().then(next=>{ setNow(()=>Date.now()); setCode(()=>next); },fail),
    choose:(request,scope)=>setChosen(current=>({...current,[request]:scope})),
    approve:request=>void approveDevice(request,chosen()[request] ?? "view").then(()=>setCode(()=>null),fail),
    deny:request=>void denyDevice(request).catch(fail),
    revoke:device=>void revokeDevice(device).catch(fail),
    close:()=>closeDialog(ID),
  }));
}
