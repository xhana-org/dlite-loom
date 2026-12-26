import { activeHost, type Host } from "../host";
import type { RuntimeIdentity } from "../agents";

type Offer = { runtime: RuntimeIdentity; nonce: string; sdp: string };

export const runtimeIdentity = (host:Host) => host.call<RuntimeIdentity>("runtime_identity");
export const runtimeTargets = () => activeHost.call<string[]>("runtime_targets");

/** Only the SDP travels over the authenticated page connection. */
export async function connectRuntime(host:Host, runtime:RuntimeIdentity) {
  const offer = await activeHost.call<Offer|null>("runtime_offer", runtime);
  if (!offer) return;
  const sdp = await host.call<string>("runtime_answer", offer);
  await activeHost.call("runtime_finish", { runtime, nonce: offer.nonce, sdp });
}
