import { followAgent, unfollowAgent, onChatChanged, openAgentHistory, type ChatChange } from "../../../services/agents";
import { activeHost, watchStatus } from "../../../services/host";
import { createHolds } from "./hostHolds";

/** `refresh`: something changed; `change` carries it when the host sent it along. */
type Reader = { refresh: (change?: ChatChange) => void; invalidate: () => void; failed: (reason:unknown) => void };
const readers = new Map<string, Set<Reader>>();
const following = new Map<string, "ready" | "retry" | Promise<boolean>>();
let manage = false;

function wake(tab:string, change?:ChatChange) {
  const state = following.get(tab);
  if (state === "retry") return attach(tab);
  if (state !== "ready") return;
  for (const reader of readers.get(tab) ?? []) reader.refresh(change);
}

// Follow first. Changes during the open are covered by the first read. A released
// subscription or changed scope invalidates the pending reply by identity.
function attach(tab:string, retry = true) {
  if (!manage) {
    following.set(tab, "ready");
    wake(tab);
    return;
  }
  const opening = openAgentHistory(tab);
  following.set(tab, opening);
  void opening.then(() => {
    if (following.get(tab) !== opening) return;
    following.set(tab, "ready");
    wake(tab);
  }, reason => {
    if (following.get(tab) !== opening) return;
    if (retry) return attach(tab, false);
    following.set(tab, "retry");
    for (const reader of readers.get(tab) ?? []) reader.failed(reason);
  });
}

// Register before reading. An event racing the acknowledgement is covered by the first read.
const holds = createHolds({
  link(changed) {
    void onChatChanged(change => wake(change.tab, change));
    watchStatus(status => {
      const online = status.link === "open";
      const allowed = online && activeHost.canNow("manage");
      const scopeChanged = allowed !== manage;
      manage = allowed;
      if (!online) following.clear();
      else if (scopeChanged) {
        for (const tab of following.keys()) {
          for (const reader of readers.get(tab) ?? []) reader.invalidate();
          attach(tab);
        }
      }
      changed(online);
    });
  },
  open: followAgent,
  close: unfollowAgent,
  opened(tab) { attach(tab); },
  failed(tab, reason) {
    following.delete(tab);
    for (const reader of readers.get(tab) ?? []) reader.failed(reason);
  },
  dropped(tab) { following.delete(tab); },
});

export function observeChat(tab:string, reader:Reader) {
  const group = readers.get(tab) ?? new Set<Reader>();
  readers.set(tab, group);
  group.add(reader);
  const release = holds.want(tab);
  if (following.get(tab) === "ready") reader.refresh();
  else if (following.get(tab) === "retry") attach(tab);
  return () => {
    group.delete(reader);
    if (!group.size) readers.delete(tab);
    release();
  };
}
