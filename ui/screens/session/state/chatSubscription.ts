import { followAgent, unfollowAgent, onChatChanged } from "../../../services/agents";
import { watchStatus } from "../../../services/host";
import { createHolds } from "./hostHolds";

type Reader = { refresh: () => void; failed: (reason:unknown) => void };
const readers = new Map<string, Set<Reader>>();
const following = new Set<string>();

function wake(tab:string) {
  if (!following.has(tab)) return;
  for (const reader of readers.get(tab) ?? []) reader.refresh();
}

// Register before reading. An event racing the acknowledgement is covered by the first read.
const holds = createHolds({
  link(changed) {
    void onChatChanged(wake);
    watchStatus(status => {
      if (status.link !== "open") following.clear();
      changed(status.link === "open");
    });
  },
  open: followAgent,
  close: unfollowAgent,
  opened(tab) {
    following.add(tab);
    wake(tab);
  },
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
  if (following.has(tab)) reader.refresh();
  return () => {
    group.delete(reader);
    if (!group.size) readers.delete(tab);
    release();
  };
}
