import { createSignal } from "solid-js";
import { activeHost, type Host, type Link } from "../../services/host";
import { runsOn } from "../../services/host/version";
import { closeDialog, openDialog, type LedState } from "../../shared/interactions/dialog";
import { buildHostsDialog, type HostRow } from "../../shared/interactions/dialogs";
import { hostLabel } from "../../shared/state/hostAlias";
import { hosts } from "../../shared/state/hostDirectory";
import { exitFailed, openHost } from "../../shared/state/hostNavigation";
import { versionOrder } from "../../shared/state/versionOrder";

export const HOSTS_DIALOG = "hosts";

const LINKS: Record<Link, { led: LedState; state: string }> = {
  open: { led: "on", state: "연결됨" },
  outdated: { led: "on", state: "연결됨 · 버전 다름" },
  connecting: { led: "wait", state: "연결 중" },
  pairing: { led: "wait", state: "등록 대기" },
  elsewhere: { led: "wait", state: "다른 창에서 사용 중" },
  offline: { led: "off", state: "오프라인" },
  revoked: { led: "off", state: "해제됨" },
};

const [syncing, setSyncing] = createSignal<readonly Host[]>([]);
const [failure, setFailure] = createSignal<string | null>(null);

/** Whether a desktop a release can be put on has an older one than another such desktop. */
const behind = (version: string) => hosts.some(host => {
  const other = host.hostStatus();
  return other.updates && other.version !== null && versionOrder(version, other.version) < 0;
});

async function sync(host: Host) {
  setFailure(() => null);
  setSyncing(now => [...now, host]);
  try { await host.call("app_update", {}, "extended"); }
  catch (code) { setFailure(() => String(code)); }
  finally { setSyncing(now => now.filter(h => h !== host)); }
}

function row(host: Host): HostRow {
  const { link, version, updates } = host.hostStatus();
  // The webgate gives this page the UI of the desktop it opens; a page without one keeps its own.
  const opens = !host.viaEasy || Boolean(globalThis.loomWebgate) || version === null || runsOn(version);
  return {
    id: host.id,
    name: hostLabel(host),
    version,
    ...LINKS[link],
    current: host === activeHost,
    open: host !== activeHost && opens ? () => void openHost(host.id) : null,
    sync: (link === "open" || link === "outdated") && updates && version !== null && behind(version) ? () => void sync(host) : null,
    syncing: syncing().includes(host),
  };
}

export function openHosts() {
  setFailure(() => null);
  openDialog(HOSTS_DIALOG, () => buildHostsDialog({
    hosts: hosts.map(row),
    failure: exitFailed() ? "UNSAVED" : failure(),
    close: () => closeDialog(HOSTS_DIALOG),
  }));
}
