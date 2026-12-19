import { createSignal } from "solid-js";
import { askResetAlert, forgetResetAlert, onResetAlertsChanged, readResetAlerts } from "../../services/push";

// The quota resets the user asked to hear about. The host (push) owns the list; the usage dialog
// and a chat stopped on its limit both read and change this one list.
const [asked,setAsked] = createSignal<ReadonlySet<number>>(new Set());
let started = false;

function start() {
  if (started) return;
  started = true;
  readResetAlerts().then(list=>setAsked(()=>new Set(list))).catch(console.error);
  void onResetAlertsChanged(list=>setAsked(()=>new Set(list)));
}

/** Whether the user asked to hear about the reset at `at_s`. */
export function resetAsked(at_s:number|null): boolean {
  start();
  return at_s !== null && asked().has(at_s);
}

/** Asks for the reset at `at_s`, or drops the ask when there is one; the host's list comes back. */
export async function toggleResetAlert(at_s:number) {
  start();
  const list = await (asked().has(at_s) ? forgetResetAlert(at_s) : askResetAlert(at_s));
  setAsked(()=>new Set(list));
}
