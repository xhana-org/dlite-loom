import { createSignal } from "solid-js";
import { activeHost, presence, type Host } from "../../services/host";
import type { Light, Seen } from "../../services/host/presence";
import { runsOn } from "../../services/host/version";
import { closeDialog, openDialog } from "../../shared/interactions/dialog";
import { buildHostsDialog, type HostRow } from "../../shared/interactions/dialogs";
import { hostLabel } from "../../shared/state/hostAlias";
import { hosts, renewed, visit } from "../../shared/state/hostDirectory";
import { exitFailed, openHost } from "../../shared/state/hostNavigation";
import { versionOrder } from "../../shared/state/versionOrder";

const HOSTS_DIALOG = "hosts";

const LIGHTS: Record<Light, string> = { on: "켜져 있음", wait: "확인 중", off: "응답 없음", none: "확인할 수 없음" };

const [seen, setSeen] = createSignal<Seen>({});
presence.watch(all => setSeen(() => all));
const [syncing, setSyncing] = createSignal<readonly Host[]>([]);
const [failure, setFailure] = createSignal<string | null>(null);

/** Whether another desktop has a newer version. */
const behind = (version: string) => hosts.some(({ id }) => {
  const other = seen()[id]?.version ?? null;
  return other !== null && versionOrder(version, other) < 0;
});

async function sync(host: Host) {
  setFailure(() => null);
  setSyncing(now => [...now, host]);
  try {
    // It restarts as the new version: the link comes back by itself and hears of it.
    await visit(host, async () => { await host.call("app_update", {}, "extended"); await renewed(host); });
    if (host !== activeHost) presence.ask([host.id]);
  }
  catch (code) { setFailure(() => String(code)); }
  finally { setSyncing(now => now.filter(h => h !== host)); }
}

function row(host: Host): HostRow {
  const { light, version } = seen()[host.id] ?? { light: "none", version: null };
  // The webgate gives this page the UI of the desktop it opens; a page without one keeps its own.
  const opens = !host.viaEasy || Boolean(globalThis.loomWebgate) || version === null || runsOn(version);
  return {
    id: host.id,
    name: hostLabel(host),
    version,
    led: light,
    state: LIGHTS[light],
    current: host === activeHost,
    open: host !== activeHost && opens ? () => void openHost(host.id) : null,
    sync: light === "on" && version !== null && behind(version) ? () => void sync(host) : null,
    syncing: syncing().includes(host),
  };
}

export function activeHostLed(): { state: Light; label: string } {
  const state = seen()[activeHost.id]?.light ?? "none";
  return { state, label: LIGHTS[state] };
}

export function openHosts() {
  setFailure(() => null);
  // The one this page is on is told of by its own link.
  presence.ask(hosts.filter(host => host !== activeHost).map(host => host.id));
  openDialog(HOSTS_DIALOG, () => buildHostsDialog({
    hosts: hosts.map(row),
    failure: exitFailed() ? "UNSAVED" : failure(),
    close: () => closeDialog(HOSTS_DIALOG),
  }));
}
