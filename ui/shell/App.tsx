import { createEffect, createMemo, createSignal, lazy, Loading, Match, Show, Switch } from "solid-js";
import { PrismLoader } from "../shared/components/PrismLoader";
import { PullRefresh } from "../shared/components/PullRefresh";
import { peekPullRefresh, registerPullRefresh } from "../shared/interactions/pullRefresh";
import { splashBackground, startupBackground } from "../shared/tokens/startup";
import { themeClass } from "../shared/tokens/theme.css";
import { activeHost, hostStatus, retryNow, startHost, viaEasy, watchStatus } from "../services/host";
import { addingHost, followPageVersion, setAddingHost } from "../shared/state/hostNavigation";
import { followExecutions, hasOtherHosts, holdHosts } from "../shared/state/hostDirectory";
import { closeDialog, openedDialog } from "../shared/interactions/dialog";
import { Dialog } from "../shared/components/Dialog";
import { StartScreen } from "../shared/components/StartScreen";
import { hostLabel } from "../shared/state/hostAlias";
import { Firewall } from "../shared/components/Firewall";
import { HostPicker } from "./sidebar/HostPicker";
import { HOSTS_DIALOG, openHosts } from "./sidebar/openHosts";
import { Pairing } from "../screens/devicePairing/Pairing";
import { startSettings } from "../shared/state/settings";
import { NeedLink } from "../screens/devicePairing/EasyLink";
import { Elsewhere } from "./Elsewhere";
import * as css from "./App.css";

const [shellReady, setShellReady] = createSignal(false);
// The main shell loads only once the host has let this page in: its screens call the host as they
// start, which a device that is not paired yet may not do. It mounts with the host's settings in.
const MainShell = lazy(
  () => Promise.all([import("./MainShell"), startSettings()]).then(([shell]) => {
    setShellReady(() => true);
    return shell;
  }),
  { export: "MainShell" },
);

/** Brief drops reconnect silently without flashing an overlay. */
const RECONNECT_OVERLAY_DELAY_MS = 600;

/** Signed in at least once since the last pairing; the workspace then stays up across drops. */
const [entered, setEntered] = createSignal(false);

watchStatus((next) => {
  followPageVersion(next);
  if (next.link === "open") {
    if (!viaEasy && next.principal.kind === "device") localStorage.setItem("loom.origin", "paired");
    setEntered(() => true);
  }
  if (next.link === "pairing" || next.link === "revoked") {
    if (entered()) closeDialog();
    setEntered(() => false);
  }
});
startHost();
followExecutions();
// The theme sits on the root element, so the page behind the app (an overscroll, a portal) has its colors too.
document.documentElement.classList.add(themeClass);

/** Only a new QR link helps. */
const NEED_LINK = "이 링크로는 연결할 수 없어요. 데스크톱 원격 접근 창에서 새 QR을 받아 다시 열어 주세요.";

const ADD_HOST = "추가할 데스크톱의 원격 접근 창에서 QR 링크를 복사해 붙여 넣으세요.";

/** Only a page that knows other desktops, or reaches its own from afar, says which one it is. */
const Splash = (props: { caption?: string; onRetry?: () => void }) =>
  <StartScreen device={viaEasy || hasOtherHosts ? hostLabel(activeHost) : undefined} choose={hasOtherHosts ? openHosts : undefined}
    caption={props.caption} retry={props.onRetry} />;

/** The webgate gets the desktop's UI, and a host's own page reloads; a desktop's page on another desktop stays as it is. */
const OUTDATED = viaEasy && !globalThis.loomWebgate ? "기기간 버전 동기화를 진행해주세요." : "버전 불일치로 앱 버전 동기화중.";

export function App() {
  let rootEl: HTMLElement | undefined;
  const link = () => hostStatus().link;
  const needLink = () => link() === "offline" && hostStatus().problem === "DENIED";
  const offlineRetryable = () => link() === "offline" && !needLink();
  /** The start screen is up, with its own way to the other desktops. */
  const starting = () => !entered() && (link() === "connecting" || link() === "open" || offlineRetryable());
  /** A disconnect inside the workspace that outlasts the silent grace window, tries to connect again included. */
  const away = createMemo(() => entered() && (link() === "offline" || link() === "connecting"), { name: "App.away" });
  const [reconnecting, setReconnecting] = createSignal(false);
  createEffect(away, (gone) => {
    if (!gone) return;
    const timer = window.setTimeout(() => setReconnecting(() => true), RECONNECT_OVERLAY_DELAY_MS);
    return () => { clearTimeout(timer); setReconnecting(() => false); };
  });
  createEffect(() => openedDialog()?.id === HOSTS_DIALOG, (shown) => shown ? holdHosts() : undefined);
  const retryIfEasy = () => { if (viaEasy && link() === "offline") retryNow(); };

  // Keep the browser status bar color aligned: full black on splash, app surface once MainShell enters.
  createEffect(() => entered() && shellReady(), (inShell) => {
    const meta = document.querySelector<HTMLMetaElement>('meta[name="theme-color"]');
    if (meta) meta.content = inShell ? startupBackground : splashBackground;
  });

  // When offline (before or after entering), pulling down from the top retries the host connection first.
  createEffect(offlineRetryable, (active) => {
    if (!active) return;
    const unregister = registerPullRefresh(() => retryNow(), "host");
    if (!entered()) peekPullRefresh();
    return unregister;
  });

  return (
    <main ref={el => { rootEl = el; }} class={[css.root, { [css.lift]: !globalThis.loomWebgate }]}>
      <Switch>
        <Match when={entered()}>
          <Loading fallback={<Splash />}>
            <div class={css.shellStage}>
              <MainShell splash={<Splash />} />
            </div>
          </Loading>
        </Match>
        <Match when={link() === "pairing" || link() === "revoked"}>
          <Pairing revoked={link() === "revoked"}/>
        </Match>
        <Match when={link() === "outdated"}>
          <p class={css.notice}>{OUTDATED}</p>
        </Match>
        <Match when={needLink()}><NeedLink message={NEED_LINK}/></Match>
        <Match when={true}>
          <Splash caption={link() === "offline" ? "연결에 실패했어요" : undefined} onRetry={retryIfEasy} />
        </Match>
      </Switch>
      <Show when={reconnecting()}>
        <div class={css.reconnectOverlay} onClick={retryIfEasy}>
          <PrismLoader size="lg" label="연결하는 중" />
        </div>
      </Show>
      <Show when={entered() && link() === "outdated"}>
        <div class={css.banner} role="status">
          {OUTDATED}
        </div>
      </Show>
      <Show when={link() === "elsewhere"}><Elsewhere /></Show>
      <Show when={hasOtherHosts && !starting() && (!entered() || reconnecting() || link() === "outdated" || link() === "elsewhere")}>
        <div class={css.switchHost}><HostPicker /></div>
      </Show>
      <Show when={addingHost()}>
        <div class={css.pairing}><NeedLink message={ADD_HOST} back={() => setAddingHost(() => false)}/></div>
      </Show>
      <Firewall label="다이얼로그"><Dialog /></Firewall>
      <PullRefresh surface={() => rootEl} />
    </main>
  );
}
