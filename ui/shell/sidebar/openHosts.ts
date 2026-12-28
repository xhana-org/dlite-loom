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
const [failure, setFailure] = createSignal<{ host: Host; code: string } | null>(null);

/** The newest version among the desktops a release can be put on. */
function newest() {
  const versions = hosts.map(host => host.hostStatus()).flatMap(s => s.updates && s.version ? [s.version] : []);
  return versions.reduce<string | null>((most, next) => most && versionOrder(most, next) >= 0 ? most : next, null);
}

async function sync(host: Host) {
  setFailure(() => null);
  setSyncing(now => [...now, host]);
  try { await host.updateApp(); }
  catch (code) { setFailure(() => ({ host, code: String(code) })); }
  finally { setSyncing(now => now.filter(h => h !== host)); }
}

function row(host: Host, latest: string | null): HostRow {
  const { link, version, updates, problem } = host.hostStatus();
  const reached = (link === "open" || link === "outdated") && !problem;
  const behind = updates && version !== null && latest !== null && versionOrder(version, latest) < 0;
  // The webgate gives this page the UI of the desktop it opens; a page without one keeps its own.
  const opens = !host.viaEasy || Boolean(globalThis.loomWebgate) || version === null || runsOn(version);
  return {
    id: host.id,
    name: hostLabel(host),
    version,
    ...LINKS[link],
    current: host === activeHost,
    open: host !== activeHost && opens ? () => void openHost(host.id) : null,
    sync: reached && behind ? () => void sync(host) : null,
    syncing: syncing().includes(host),
  };
}

export function openHosts() {
  setFailure(() => null);
  openDialog(HOSTS_DIALOG, () => {
    const latest = newest(), failed = failure();
    return buildHostsDialog({
      hosts: hosts.map(host => row(host, latest)),
      failure: failed && { name: hostLabel(failed.host), code: failed.code },
      stuck: exitFailed(),
      close: () => closeDialog(HOSTS_DIALOG),
    });
  });
}
