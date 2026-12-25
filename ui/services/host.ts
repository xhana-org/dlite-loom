import { desktop } from "./native";
import { selectedTarget, targets } from "./host/easyTarget";
import { createHost } from "./host/hostConnection";
export * from "./host/hostConnection";

const selected = selectedTarget(desktop);

/** A page keeps one immutable command destination, including for delayed callbacks. */
export const activeHost = createHost(selected);
export const { local:localDesktop, viaEasy, easyTicket, easyShareLink, hostStatus, currentStatus, watchStatus, can,
  pairingKey, signIn, retryNow, startHost, call, listen, watchRecord } = activeHost;

export function otherHosts() {
  const others = targets().filter(t => t.host !== activeHost.id).map(t => createHost(t));
  if (selected && (desktop || localStorage.getItem("loom.origin") === "paired")) others.unshift(createHost(null));
  return others;
}
