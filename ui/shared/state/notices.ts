import { createSignal } from "solid-js";
import { watchStatus } from "../../services/host";
import { askNotice, cancelNotice, onPendingChanged, readPending, type PendingNotice } from "../../services/notices";

// The notifications waiting for their time. The host (notice) owns the list; the usage dialog, a chat
// stopped on its limit and the settings all read and change this one list.
const [pending,setPending] = createSignal<readonly PendingNotice[]>([]);
let started = false;

/** Reads the list, again until it answers. */
function read() {
  readPending().then(list=>setPending(()=>list), ()=>setTimeout(read, 1000));
}

function start() {
  if (started) return;
  started = true;
  void onPendingChanged(list=>setPending(()=>list));
  // Each time the host lets the page in again: it may have restarted, or sent some while away.
  let link = "";
  watchStatus(next=>{
    if (next.link === "open" && link !== "open") read();
    link = next.link;
  });
}

/** The notifications waiting for their time. */
export function pendingNotices(): readonly PendingNotice[] {
  start();
  return pending();
}

const askedReset = (at_s:number) => pendingNotices().find(p=>p.kind === "quota_reset" && p.grade === "asked" && p.at_s === at_s);

/** Whether the user asked to hear about the reset at `at_s`. */
export function resetAsked(at_s:number|null): boolean {
  return at_s !== null && askedReset(at_s) !== undefined;
}

/** Asks for the reset at `at_s`, or calls the ask off when there is one; the host's list comes back. */
export async function toggleResetAlert(at_s:number) {
  const asked = askedReset(at_s);
  const list = await (asked ? cancelNotice(asked.id) : askNotice("quota_reset", at_s));
  setPending(()=>list);
}
