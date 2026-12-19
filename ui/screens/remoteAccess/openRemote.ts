import { createSignal } from "solid-js";
import type { Scope } from "../../services/host";
import {
  approveDevice, denyDevice, disableEasy, disableRemote, enableEasy, enableRemote, newEasyLink, newPairingCode,
  pairingRequests, remoteDevices, remoteStatus, revokeDevice, setDeviceScope, setEasySite, watchRemote,
  type EasyLink, type RemoteCode, type RemoteDevice, type RemoteRequest, type RemoteView,
} from "../../services/remote";
import { closeDialog, openDialog, openedDialog } from "../../shared/interactions/dialog";
import { buildRemoteDialog } from "../../shared/interactions/dialogs";

const ID = "remote";
const [view,setView] = createSignal<RemoteView|null>(null);
const [code,setCode] = createSignal<RemoteCode|null>(null);
const [easyLink,setEasyLink] = createSignal<EasyLink|null>(null);
const [requests,setRequests] = createSignal<RemoteRequest[]>([]);
const [devices,setDevices] = createSignal<RemoteDevice[]>([]);
const [chosen,setChosen] = createSignal<Record<string,Scope>>({});
const [busy,setBusy] = createSignal(false);
const [failure,setFailure] = createSignal("");
const [now,setNow] = createSignal(Date.now());

const FAILED = "처리하지 못했어요. 잠시 뒤 다시 해 주세요.";
const FAILURES: Record<string,string> = {
  NO_SITE: "웹 앱 주소가 없어요. Easy Connect의 웹 앱 주소를 적어 주세요.",
  SITE: "웹 앱 주소는 https://로 시작해야 해요.",
  KEY_STORE: "이 컴퓨터의 키 저장소(자격 증명 관리자·키체인·키링)를 읽지 못했어요. 잠겨 있으면 풀고 다시 해 주세요.",
};
let clock: number|undefined;
let stop: (()=>void)|undefined;
const fail = (reason?:unknown) => setFailure(()=>FAILURES[String(reason)] ?? FAILED);

async function refresh() {
  try {
    const [nextView,nextRequests,nextDevices] = await Promise.all([remoteStatus(),pairingRequests(),remoteDevices()]);
    setView(()=>nextView);
    setRequests(()=>nextRequests);
    setDevices(()=>nextDevices);
    if(!nextView.status.enabled)setCode(()=>null);
    if(!nextView.easy.enabled)setEasyLink(()=>null);
  } catch { fail(); }
}

async function toggle(on:boolean) {
  setBusy(()=>true);
  setFailure(()=>"");
  try { setView(await (on?enableRemote():disableRemote())); } catch { fail(); }
  finally { setBusy(()=>false); }
}

async function toggleEasy(on:boolean) {
  setBusy(()=>true);
  setFailure(()=>"");
  try { setView(await (on?enableEasy():disableEasy())); if(!on)setEasyLink(()=>null); } catch(reason) { fail(reason); }
  finally { setBusy(()=>false); }
}

/** The remote access window (title bar, desktop only). Follows the host's "remote-changed". */
export function openRemote() {
  setFailure(()=>"");
  void refresh();
  clearInterval(clock);
  stop?.();
  void watchRemote(()=>void refresh()).then(unsubscribe=>{ stop = unsubscribe; });
  // Relays connect in the background, with no event: re-read the status while the window is up,
  // often while Easy Connect is still finding them.
  let ticks = 0;
  clock = window.setInterval(()=>{
    if(openedDialog()?.id!==ID){ clearInterval(clock); stop?.(); stop = undefined; return; }
    const easy = view()?.easy;
    if(++ticks%15===0 || (easy?.enabled && !easy.relays))void refresh();
    if(ticks%15===0)setNow(()=>Date.now());
  },1000);
  openDialog(ID,()=>buildRemoteDialog({
    view:view(), code:code(), requests:requests(), devices:devices(), chosen:chosen(),
    busy:busy(), failure:failure(), now:now(),
    toggle:on=>void toggle(on),
    easyLink:easyLink(),
    toggleEasy:on=>void toggleEasy(on),
    newEasyLink:()=>void newEasyLink().then(next=>{ setFailure(()=>""); setNow(()=>Date.now()); setEasyLink(()=>next); },fail),
    saveSite:site=>void setEasySite(site||null).then(next=>{ setFailure(()=>""); setView(()=>next); setEasyLink(()=>null); },fail),
    copy:text=>void navigator.clipboard.writeText(text).catch(fail),
    newCode:()=>void newPairingCode().then(next=>{ setNow(()=>Date.now()); setCode(()=>next); },fail),
    choose:(request,scope)=>setChosen(current=>({...current,[request]:scope})),
    approve:request=>void approveDevice(request,chosen()[request] ?? "view").then(()=>setCode(()=>null),fail),
    deny:request=>void denyDevice(request).catch(fail),
    setScope:(device,scope)=>void setDeviceScope(device,scope).catch(fail),
    revoke:device=>void revokeDevice(device).catch(fail),
    close:()=>closeDialog(ID),
  }));
}
