import { currentStatus } from "../../services/host";
import { desktop } from "../../services/native";
import { installed, installWay, watchInstall } from "../../shared/platform/install";
import { apple } from "../../shared/platform/iosShareSheet";
import { createSignal } from "solid-js";
import { closeDialog, openDialog, openedDialog } from "../../shared/interactions/dialog";
import { buildInstallDialog, type InstallDialogContext } from "../../shared/interactions/dialogs";

// Offers the home-screen app to a paired device that opened the workspace in a browser tab
// without it (Android keeps the sign-in after the app is removed, so the pairing screen and its
// guide are skipped). Shown only when the app is known to be missing:
// - Chromium fires its install event only while the app is not installed; no event, no offer.
// - iOS has no such event: Safari is told once, since its storage is apart from the app's.
// Once shown, it stays quiet for QUIET_MS on this browser, however it was closed.

const ID = "install";
const KEY = "loom.installOffer";
const QUIET_MS = 30 * 24 * 60 * 60 * 1000;
let offered = false;
const [later, setLater] = createSignal(false);

function quiet(): boolean {
  try {
    const at = Number(localStorage.getItem(KEY));
    return at > 0 && Date.now() - at < QUIET_MS;
  } catch { return true; }
}

function remember() {
  try { localStorage.setItem(KEY, String(Date.now())); } catch { /* storage off: once per page */ }
}

/** The way to offer now, or null when there is nothing to offer. */
function offer(): InstallDialogContext["way"] & { install?: () => Promise<boolean> } | null {
  const way = installWay();
  if (way.kind === "prompt") return { kind: "prompt", install: way.install };
  // Chromium with no install event lands on the generic menu steps: it may be installed already.
  if (way.kind === "manual" && apple()) return { kind: "steps", steps: way.steps };
  return null;
}

function tryOffer() {
  if (offered || installed() || quiet() || openedDialog()) return;
  const way = offer();
  if (!way) return;
  offered = true;
  remember();
  const close = () => closeDialog(ID);
  setLater(() => false);
  openDialog(ID, () => buildInstallDialog({
    way,
    later: later(),
    install: () => { close(); void way.install?.(); },
    postpone: () => setLater(() => true),
    close,
  }));
}

/** Starts watching; returns the stop. Does nothing on the desktop or inside the installed app. */
export function offerInstall(): () => void {
  if (desktop || installed() || currentStatus().principal.kind !== "device") return () => {};
  tryOffer();
  return watchInstall((way) => {
    // Installed while the offer is up (from the browser's own menu): it is no longer needed.
    if (way.kind !== "prompt" && openedDialog()?.id === ID && !apple()) closeDialog(ID);
    else tryOffer();
  });
}
