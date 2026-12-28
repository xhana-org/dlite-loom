import { desktop } from "./native";
import { selectedTarget, targets } from "./host/easyTarget";
import { createHost } from "./host/hostConnection";
import { createPresence, type Presence } from "./host/presence";
export * from "./host/hostConnection";

const selected = selectedTarget(desktop);

/** A page keeps one immutable command destination, including for delayed callbacks. */
export const activeHost = createHost(selected);
export const { local:localDesktop, viaEasy, easyTicket, easyShareLink, hostStatus, currentStatus, watchStatus, can,
  pairingKey, signIn, retryNow, startHost, call, listen, watchRecord } = activeHost;

/** Which desktops are there. The webgate asks where there is one, and this page itself where there is none. */
export const presence: Presence = globalThis.loomWebgate?.presence ?? ownPresence();
function ownPresence() {
  const own = createPresence(), { id } = activeHost;
  own.asked(id);
  watchStatus(({ link, version, problem }) => {
    if (link === "connecting") return;
    if (link !== "offline") own.learn(id, true, version);
    else own.failed(id, problem ?? (viaEasy ? null : "NO_ANSWER"));
  });
  return own;
}

export function otherHosts() {
  const others = targets().filter(t => t.host !== activeHost.id).map(t => createHost(t));
  if (selected && (desktop || localStorage.getItem("loom.origin") === "paired")) others.unshift(createHost(null));
  return others;
}
