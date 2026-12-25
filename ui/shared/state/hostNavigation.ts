import { createSignal } from "solid-js";
import { activeHost, type Status } from "../../services/host";
import { adoptLink, selectTarget } from "../../services/host/easyTarget";
import { leavePage } from "./pageExit";

const [exitFailed, setExitFailed] = createSignal(false);
export { exitFailed };

async function navigate(select:() => boolean) {
  setExitFailed(() => false);
  let valid = true;
  try {
    await leavePage(() => {
      valid = select();
      if (valid) location.reload();
    });
  } catch { setExitFailed(() => true); }
  return valid;
}

export function openHost(id:string, tab?:string) {
  return navigate(() => { selectTarget(id, tab); return true; });
}

export const openEasyLink = (text:string) => navigate(() => adoptLink(text));

/** Only the page's own server can replace its assets. Stop after one reload per version. */
export function followPageVersion(status:Status) {
  if (activeHost.viaEasy) return;
  const key = "loom.reloadedFor." + activeHost.id;
  if (status.link === "open") sessionStorage.removeItem(key);
  if (status.link !== "outdated" || !status.versions) return;
  const version = status.versions.protocol + "-" + status.versions.asset;
  if (sessionStorage.getItem(key) === version) return;
  void leavePage(async () => {
    sessionStorage.setItem(key, version);
    try { await (await navigator.serviceWorker?.getRegistration())?.update(); } catch { /* reload anyway */ }
    location.reload();
  }).catch(() => setExitFailed(() => true));
}
