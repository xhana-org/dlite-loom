import { createSignal } from "solid-js";
import { activeHost, type Status } from "../../services/host";
import { adoptLink, selectTarget, targetsSaved } from "../../services/host/easyTarget";
import { leavePage } from "./pageExit";

const [exitFailed, setExitFailed] = createSignal(false);
export { exitFailed };

/** Whether the pairing screen is up over the app, to add another desktop. */
const [addingHost, setAddingHost] = createSignal(false);
export { addingHost, setAddingHost };

async function navigate(select:() => boolean) {
  setExitFailed(() => false);
  let valid = true;
  const go = async () => {
    valid = select();
    if (!valid) return;
    await targetsSaved();
    location.reload();
  };
  try {
    await leavePage(go).catch(why => {
      if (activeHost.currentStatus().link === "open") throw why;
      // What cannot be saved now, with the desktop away, does not hold the user here.
      return go();
    });
  } catch { setExitFailed(() => true); }
  return valid;
}

export function openHost(id:string) {
  return navigate(() => { selectTarget(id); return true; });
}

export const openEasyLink = (text:string) => navigate(() => adoptLink(text));

// The webgate this UI runs in replaces it when the desktop has another: it leaves the way a host switch does.
if (globalThis.loomWebgate) globalThis.loomWebgate.leave = leavePage;

/** A page its host served itself reloads when that host is of another version, once for each. */
export function followPageVersion(status:Status) {
  if (activeHost.viaEasy) return;
  const key = "loom.reloadedFor." + activeHost.id;
  if (status.link === "open") sessionStorage.removeItem(key);
  const { version } = status;
  if (status.link !== "outdated" || !version || sessionStorage.getItem(key) === version) return;
  void leavePage(async () => {
    sessionStorage.setItem(key, version);
    try { await (await navigator.serviceWorker?.getRegistration())?.update(); } catch { /* reload anyway */ }
    location.reload();
  }).catch(() => setExitFailed(() => true));
}
