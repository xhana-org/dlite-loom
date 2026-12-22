import { createSignal } from "solid-js";
import {
  checkRemote, disableEasy, disableRemote, enableEasy, enableRemote, newEasyLink, newPairingCode,
  remoteDevices, remoteStatus, watchRemote,
  type EasyLink, type RemoteCode, type RemoteDevice, type RemoteView,
} from "../../services/remote";
import { openSettings } from "../settings/openSettings";
import { closeDialog, openDialog, openedDialog } from "../../shared/interactions/dialog";
import { buildRemoteDialog } from "../../shared/interactions/dialogs";

const ID = "remote";
const [view,setView] = createSignal<RemoteView|null>(null);
const [code,setCode] = createSignal<RemoteCode|null>(null);
const [easyLink,setEasyLink] = createSignal<EasyLink|null>(null);
const [devices,setDevices] = createSignal<RemoteDevice[]>([]);
const [copied,setCopied] = createSignal(false);
const [busy,setBusy] = createSignal(false);
const [failure,setFailure] = createSignal("");
const [now,setNow] = createSignal(Date.now());

const FAILED = "처리하지 못했어요. 잠시 뒤 다시 해 주세요.";
const FAILURES: Record<string,string> = {
  KEY_STORE: "이 컴퓨터의 키 저장소(자격 증명 관리자·키체인·키링)를 읽지 못했어요. 잠겨 있으면 풀고 다시 해 주세요.",
};
let clock: number|undefined;
let copyTimer: number|undefined;
let stop: (()=>void)|undefined;
const fail = (reason?:unknown) => setFailure(()=>FAILURES[String(reason)] ?? FAILED);

async function generateEasyLink() {
  try {
    const next = await newEasyLink();
    setFailure(()=>"");
    setNow(()=>Date.now());
    setEasyLink(()=>next);
  } catch(reason) { fail(reason); }
}

async function refresh(autoQr = false) {
  try {
    const [nextView,nextDevices] = await Promise.all([remoteStatus(),remoteDevices()]);
    setView(()=>nextView);
    setDevices(()=>nextDevices);
    if(!nextView.status.enabled)setCode(()=>null);
    if(!nextView.easy.enabled)setEasyLink(()=>null);
    else if(autoQr) {
      const current = easyLink();
      if(!current || current.expires_ms <= Date.now()) void generateEasyLink();
    }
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
  try {
    const next = await (on?enableEasy():disableEasy());
    setView(()=>next);
    if(on) await generateEasyLink();
    else setEasyLink(()=>null);
  } catch(reason) { fail(reason); }
  finally { setBusy(()=>false); }
}

function copyText(text:string) {
  void navigator.clipboard.writeText(text).then(() => {
    setCopied(()=>true);
    clearTimeout(copyTimer);
    copyTimer = window.setTimeout(()=>setCopied(()=>false), 1500);
  }, fail);
}

/** The remote access window (title bar, desktop only). Follows the host's "remote-changed". */
export function openRemote() {
  setFailure(()=>"");
  setCopied(()=>false);
  void refresh(true);
  // The address shown is checked against Tailscale each time the window opens; the host's
  // "remote-changed" brings the answer, so a toggle made meanwhile is never overwritten.
  void checkRemote().catch(()=>{});
  clearInterval(clock);
  stop?.();
  void watchRemote(()=>void refresh()).then(unsubscribe=>{ stop = unsubscribe; });
  // Tick every second while a QR link or pairing code countdown is live; poll relays/status every 15s.
  let ticks = 0;
  clock = window.setInterval(()=>{
    if(openedDialog()?.id!==ID){ clearInterval(clock); stop?.(); stop = undefined; return; }
    const easy = view()?.easy;
    const currentNow = Date.now();
    const hasCountdown = (easyLink()?.expires_ms ?? 0) > currentNow || (code()?.expires_ms ?? 0) > currentNow;
    if(++ticks%15===0 || (easy?.enabled && !easy.relays))void refresh();
    if(hasCountdown || ticks%15===0)setNow(()=>currentNow);
  },1000);
  openDialog(ID,()=>buildRemoteDialog({
    view:view(), code:code(), devices:devices(),
    busy:busy(), failure:failure(), now:now(), copied:copied(),
    toggle:on=>void toggle(on),
    easyLink:easyLink(),
    toggleEasy:on=>void toggleEasy(on),
    newEasyLink:()=>void generateEasyLink(),
    openDeviceSettings:()=>openSettings("devices"),
    copy:copyText,
    newCode:()=>void newPairingCode().then(next=>{ setNow(()=>Date.now()); setCode(()=>next); },fail),
    close:()=>closeDialog(ID),
  }));
}
