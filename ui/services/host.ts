import { desktop } from "./native";
import { selectedTarget, targets } from "./host/easyTarget";
import { createHost } from "./host/hostConnection";
import { createPresence, type Presence } from "./host/presence";
export * from "./host/hostConnection";

/** The webgate has no desktop of its own; a page that a desktop serves starts at that one. */
const selected = selectedTarget(!globalThis.loomWebgate);

/** A page keeps one immutable command destination, including for delayed callbacks. */
export const activeHost = createHost(selected);
export const { local:localDesktop, viaEasy, easyTicket, hostStatus, currentStatus, watchStatus, can,
  pairingKey, signIn, retryNow, startHost, call, listen, watchRecord } = activeHost;

/** Which desktops are there. The webgate asks where there is one, and this page itself where there is none. */
export const presence: Presence = globalThis.loomWebgate?.presence ?? ownPresence();
function ownPresence() {
  const own = createPresence(), { id } = activeHost;
  own.asked(id);
  watchStatus(({ link, version, problem }) => {
    if (link === "connecting") return;
    if (link !== "offline") own.learn(id, "on", version);
    else own.failed(id, problem ?? (localDesktop ? "UNREACHED" : null));
  });
  return own;
}

export function otherHosts() {
  const others = targets().filter(t => t.host !== activeHost.id).map(t => createHost(t));
  if (selected && (desktop || localStorage.getItem("loom.origin") === "paired")) others.unshift(createHost(null));
  return others;
}
