import { createSignal } from "solid-js";
import { accountParts } from "../../shared/accounts";
import { closeDialog, openDialog } from "../../shared/interactions/dialog";
import { setAddingHost } from "../../shared/state/hostNavigation";
import { buildSettingsDialog } from "../../shared/interactions/dialogs";
import { changeSetting, settingsView } from "../../shared/state/settings";
import { activeHost, currentStatus, type Scope } from "../../services/host";
import { hostFallbackName, readHostAlias, writeHostAlias } from "../../shared/state/hostAlias";
import { localDesktop } from "../../services/host";
import { clearWebCache, desktop as inApp, editAcp, reloadAcp, setLaunchSwitch, showAcpDefaults } from "../../services/native";
import {
  installStepText,
  installWay,
  watchInstall,
  type InstallWay,
} from "../../shared/platform/install";
import type { AgentAccounts, AgentModes, AppInstallContext, RelayContext, WebCacheContext } from "../../shared/interactions/dialogs";
import { leave, remoteDevices, revokeDevice, setDeviceScope, thisDevice, watchRemote, type RemoteDevice } from "../../services/remote";
import { accountLabel, addAccountFor, allowXhanaFor, changeAgent, ensureRegistry, registry, removeAccountOf, usable } from "../../shared/state/agentRegistry";
import { runInNewTerminal } from "../../shared/state/terminalRun";
import { pickRelayTarget, relayTargets } from "./RelayTargetPicker";
import { ACP_UNREAD, providerModels, resetProviderModels } from "./providerModels";
import { openReport } from "../feedback/ReportSheet";
import {
  pushSubscribed,
  pushSupport,
  pushTest,
  subscribePush,
  unsubscribePush,
  type PushReport,
} from "../../services/notices";
import { pendingNotices } from "../../shared/state/notices";

const [failure, setFailure] = createSignal("");
const [savingLaunchSwitch, setSavingLaunchSwitch] = createSignal(false);

async function saveLaunchSwitch(agent: string, name: string, enabled: boolean) {
  if (savingLaunchSwitch()) return;
  setSavingLaunchSwitch(() => true);
  setFailure(() => "");
  try {
    await setLaunchSwitch(agent, name, enabled);
  } catch (reason) {
    setFailure(() => ACP_UNREAD[String(reason)]
      ?? "실행 설정을 저장하지 못했어요. 실행 명령과 파일 쓰기 권한을 확인해 주세요.");
  } finally {
    setSavingLaunchSwitch(() => false);
  }
}
const [subscribed, setSubscribed] = createSignal<boolean | null>(null);
const [support, setSupport] = createSignal(pushSupport());
const [busy, setBusy] = createSignal(false);
const [result, setResult] = createSignal("");
const [install, setInstall] = createSignal<InstallWay>({ kind: "none" });
const [devices, setDevices] = createSignal<RemoteDevice[]>([]);
let watchingDevices = false;
/** Only the newest read lands: answers can come back in any order. */
let deviceReads = 0;
let watchingInstall = false;

/** The mobile section's install row: the browser's own prompt, or steps to follow. */
function appInstall(way: InstallWay): AppInstallContext {
  switch (way.kind) {
    case "installed":
      return { way: "installed", steps: [], install: () => {} };
    case "prompt":
      return { way: "prompt", steps: [], install: () => void way.install() };
    case "manual":
      return { way: "steps", steps: way.steps.map(installStepText), install: () => {} };
    case "none":
      return {
        way: "steps",
        steps: [
          "브라우저 주소창이나 메뉴에서 '설치'(또는 '홈 화면에 추가')를 누릅니다.",
        ],
        install: () => {},
      };
  }
}

const PUSH_FAILURES: Record<string, string> = {
  OFFLINE: "데스크톱과 연결되어 있지 않아요.",
  DENIED:
    "알림이 차단돼 있어요. 홈 화면의 앱 아이콘을 길게 눌러 앱 정보 → 알림에서 허용한 뒤 다시 켜 주세요(브라우저에서 열었다면 브라우저의 사이트 설정에서).",
  DISMISSED:
    "알림 권한을 받지 못했어요. 권한 창이 뜨지 않았다면 홈 화면의 앱 아이콘을 길게 눌러 앱 정보 → 알림에서 허용한 뒤 다시 켜 주세요.",
  UNSUPPORTED: "이 브라우저에서는 알림을 받을 수 없어요.",
  PUSH_ENDPOINT: "이 브라우저의 알림 서버는 쓸 수 없어요.",
  PUSH_FULL:
    "알림을 받는 기기가 너무 많아요. 쓰지 않는 기기를 데스크톱 설정 → 기기에서 해제해 주세요.",
  PUSH_BUSY: "시험 알림을 너무 자주 보냈어요. 1분 뒤 다시 해 주세요.",
  KEY_STORE: "데스크톱의 키 저장소(자격 증명 관리자·키체인·키링)를 읽지 못했어요. 데스크톱에서 잠금을 풀고 다시 해 주세요.",
};
const pushFailed = (reason: unknown) =>
  setResult(
    () =>
      PUSH_FAILURES[String(reason)] ??
      "처리하지 못했어요. 잠시 뒤 다시 해 주세요.",
  );

function reported(report: PushReport, desktop: boolean) {
  const { delivered, gone, failed } = report;
  if (delivered + gone + failed === 0)
    return desktop
      ? "알림을 켠 기기가 없어요. 휴대폰의 설정 창에서 '현재 기기에서 알림 활성화'를 켜 주세요."
      : "이 기기는 알림을 받고 있지 않아요. 먼저 '현재 기기에서 알림 활성화'를 켜 주세요.";
  const parts = [`${delivered}곳에 보냈어요.`];
  if (gone) parts.push(`${gone}곳은 구독이 끝나 목록에서 뺐어요.`);
  if (failed) parts.push(`${failed}곳에는 보내지 못했어요.`);
  return parts.join(" ");
}

async function readPush() {
  setSupport(() => pushSupport());
  try {
    const now = await pushSubscribed();
    setSubscribed(() => now);
  } catch {
    setSubscribed(() => null);
  }
}

async function togglePush(on: boolean) {
  setBusy(() => true);
  setResult(() => "");
  try {
    await (on ? subscribePush() : unsubscribePush());
    setSubscribed(() => on);
    if (on)
      setResult(
        () => "이 기기에서 알림을 받아요. '테스트 알림 전송'으로 확인해 보세요.",
      );
  } catch (reason) {
    pushFailed(reason);
  } finally {
    setBusy(() => false);
    setSupport(() => pushSupport());
  }
}

async function testPush(desktop: boolean) {
  setBusy(() => true);
  setResult(() => "");
  try {
    const report = await pushTest();
    setResult(() => reported(report, desktop));
  } catch (reason) {
    pushFailed(reason);
  } finally {
    setBusy(() => false);
  }
}

/** The desktop sees every paired device; a device sees itself. A failed read keeps the last list
 * and says so: this is the only place devices are listed, so an empty one must mean none. */
const DEVICES_UNREAD = "기기 목록을 읽지 못했어요. 잠시 뒤 다시 열어 주세요.";
async function readDevices(desktop: boolean) {
  const read = ++deviceReads;
  try {
    const list = await (desktop ? remoteDevices() : thisDevice().then((d) => (d ? [d] : [])));
    if (read !== deviceReads) return;
    setDevices(() => list);
    if (failure() === DEVICES_UNREAD) setFailure(() => "");
  } catch {
    if (read === deviceReads) setFailure(() => DEVICES_UNREAD);
  }
}

/** A failed change re-reads, so the choice shows what the host kept. */
async function changeScope(id: string, scope: Scope) {
  setFailure(() => "");
  try {
    await setDeviceScope(id, scope);
  } catch {
    setFailure(() => "권한을 바꾸지 못했어요. 잠시 뒤 다시 해 주세요.");
    void readDevices(true);
  }
}

/** The desktop unpairs a device; a device unpairs itself and the host's close sends it back to pairing. */
async function releaseDevice(desktop: boolean, id: string) {
  setFailure(() => "");
  try {
    await (desktop ? revokeDevice(id) : leave());
    if (desktop) void readDevices(true);
  } catch {
    // A device that left loses its link before the answer comes: that is the leave working.
    if (currentStatus().link !== "revoked") setFailure(() => "기기를 해제하지 못했어요. 잠시 뒤 다시 해 주세요.");
  }
}

/** The agents to offer, with the `mode` choices each one's sessions last reported. */
function agentModes(): AgentModes[] {
  const known = registry();
  return (known?.agents ?? []).filter(usable).map((a) => ({
    key: a.key,
    name: a.name,
    mode: a.mode ?? "",
    modes: (known?.options[a.key] ?? []).find((o) => o.category === "mode")?.choices ?? [],
    launchSwitches: known?.launch_switches?.[a.key],
    xhanaMissing: known?.rules[a.key]?.present === false,
  }));
}

/** Signs in to `account` in a new terminal of the shown workspace, its shell pointed at the account. */
function login(account: string) {
  const agent = registry()?.agents.find((a) => a.key === accountParts(account).agent);
  if (!agent?.login) return;
  const show = runInNewTerminal({ command: agent.login, account });
  if (!show) { setFailure(() => "로그인할 터미널을 열 워크스페이스가 없어요. 워크스페이스를 하나 연 뒤 다시 해 주세요."); return; }
  closeDialog("settings");
  show();
}

/** The account whose removal waits for a second press. */
const [arming, setArming] = createSignal<string | null>(null);
const REMOVE_REFUSED: Record<string, string> = {
  IN_USE: "이 계정을 쓰는 세션이 있어 지울 수 없어요. 그 세션을 다른 계정으로 바꾸거나 지운 뒤 다시 해 주세요.",
  DEFAULT: "새 세션이 쓰는 계정이라 지울 수 없어요. 위에서 다른 계정을 고른 뒤 지워 주세요.",
};

/** Whether this device may change accounts, and says so when it may not. */
function manage() {
  setFailure(() => "");
  if (activeHost.canNow("manage")) return true;
  setFailure(() => "설정 변경에는 완전 권한이 필요합니다.");
  return false;
}

/** Agents in use that can take more than one account, with theirs; adding, signing in and removing one. */
function agentAccounts(): AgentAccounts {
  return {
    agents: (registry()?.agents ?? []).filter((a) => a.on && a.login !== null),
    label: accountLabel,
    add: (agent) => {
      if (!manage()) return;
      addAccountFor(agent).then(login, () => setFailure(() => "계정을 만들지 못했어요. 잠시 뒤 다시 해 주세요."));
    },
    login: (account) => { if (manage()) login(account); },
    arming: arming(),
    arm: (account) => { setFailure(() => ""); setArming(() => account); },
    remove: (account) => {
      setArming(() => null);
      if (!manage()) return;
      removeAccountOf(account).catch((reason) =>
        setFailure(() => REMOVE_REFUSED[String(reason)] ?? "계정을 지우지 못했어요. 잠시 뒤 다시 해 주세요."),
      );
    },
  };
}

/** Where the new sessions of each agent to offer go on at their usage limit. */
function relay(): RelayContext {
  return {
    agents: (registry()?.agents ?? []).filter(usable),
    targets: relayTargets().length,
    label: accountLabel,
    pick: (agent) => { if (manage()) pickRelayTarget(agent); },
  };
}

const [cacheStep, setCacheStep] = createSignal<WebCacheContext["step"]>("idle");
async function clearCache() {
  setCacheStep(() => "clearing");
  try {
    await clearWebCache();
    setCacheStep(() => "cleared");
  } catch { setCacheStep(() => "failed"); }
}

/** The settings window (title bar gear). Values and limits follow state/settings as they change. */
export function openSettings(section?: string) {
  setFailure(() => "");
  setArming(() => null);
  resetProviderModels();
  if (cacheStep() !== "clearing") setCacheStep(() => "idle");
  void ensureRegistry().catch(() => {});
  setResult(() => "");
  void readPush();
  if (!localDesktop) {
    setInstall(() => installWay());
    if (!watchingInstall) {
      watchingInstall = true;
      watchInstall((next) => setInstall(() => next));
    }
  }
  const desktop = currentStatus().principal.kind === "local";
  setDevices(() => []);
  void readDevices(desktop);
  if (desktop && !watchingDevices) {
    watchingDevices = true;
    watchRemote(() => void readDevices(true));
  }
  openDialog("settings", () =>
    buildSettingsDialog({
      values: settingsView().values,
      rules: settingsView().keys,
      problem: settingsView().problem,
      acp: inApp && desktop && localDesktop ? {
        problem: settingsView().acp_problem,
        savingLaunchSwitch: savingLaunchSwitch(),
        setLaunchSwitch: saveLaunchSwitch,
        defaults: () => {
          setFailure(() => "");
          void showAcpDefaults().catch(() => setFailure(() => "ACP 기본 설정을 열 수 없어요."));
        },
        edit: () => {
          setFailure(() => "");
          void editAcp().catch(() => setFailure(() => "acp.json을 열 수 없어요."));
        },
        reload: () => {
          setFailure(() => "");
          void reloadAcp().catch(() => setFailure(() => "ACP 설정을 다시 읽지 못했어요."));
        },
      } : undefined,
      failure: failure(),
      save: (key, value) => {
        setFailure(() => "");
        if (!activeHost.canNow("manage")) { setFailure(() => "설정 변경에는 완전 권한이 필요합니다."); return; }
        changeSetting(key, value as never).catch(() =>
          setFailure(() => "저장하지 못했어요. 잠시 뒤 다시 해 주세요."),
        );
      },
      agents: agentModes(),
      setMode: (agent, mode) => {
        setFailure(() => "");
        if (!activeHost.canNow("manage")) { setFailure(() => "설정 변경에는 완전 권한이 필요합니다."); return; }
        changeAgent(agent, { mode }).catch((reason) => setFailure(() => ACP_UNREAD[String(reason)] ?? "저장하지 못했어요. 잠시 뒤 다시 해 주세요."));
      },
      allowXhana: (agent) => {
        setFailure(() => "");
        allowXhanaFor(agent).catch(() => setFailure(() => "xhana 허용 규칙을 넣지 못했어요. 설정 파일이 주석 등으로 고칠 수 없는 모양일 수 있어요."));
      },
      accounts: agentAccounts(),
      relay: relay(),
      providers: providerModels(
        (text) => setFailure(() => text),
        () => {
          if (activeHost.canNow("manage")) return true;
          setFailure(() => "프로바이더·모델 변경에는 완전 권한이 필요합니다.");
          return false;
        },
      ),
      notify: {
        desktop,
        support: support(),
        subscribed: subscribed(),
        busy: busy(),
        result: result(),
        waiting: pendingNotices().filter((p) => p.grade !== "ambient").length,
        toggle: (on) => void togglePush(on),
        test: () => void testPush(desktop),
      },
      devices: {
        desktop,
        current: desktop ? {
          name: hostFallbackName(activeHost),
          alias: readHostAlias(activeHost.id),
          setAlias: (next) => writeHostAlias(activeHost.id, next),
        } : undefined,
        list: devices(),
        // On success the host's "remote-changed" brings the new list.
        setScope: (id, scope) => void changeScope(id, scope),
        release: (id) => void releaseDevice(desktop, id),
        connect: () => { closeDialog("settings"); setAddingHost(() => true); },
      },
      cache: inApp ? { step: cacheStep(), clear: () => void clearCache() } : null,
      app: localDesktop ? null : appInstall(install()),
      report: () => openReport(),
      close: () => closeDialog("settings"),
    }),
    section,
  );
}
