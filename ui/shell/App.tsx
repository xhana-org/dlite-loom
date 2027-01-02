import { createEffect, createSignal, lazy, Loading, Match, Show, Switch } from "solid-js";
import { PrismLoader } from "../shared/components/PrismLoader";
import { PullRefresh } from "../shared/components/PullRefresh";
import { peekPullRefresh, registerPullRefresh } from "../shared/interactions/pullRefresh";
import { lightStartupBackground, splashBackground, startupBackground } from "../shared/tokens/startup";
import { themeClass } from "../shared/tokens/theme.css";
import { activeHost, hostStatus, localDesktop, retryNow, startHost, viaEasy, watchStatus } from "../services/host";
import { addingHost, followPageVersion, setAddingHost } from "../shared/state/hostNavigation";
import { followExecutions, hasOtherHosts } from "../shared/state/hostDirectory";
import { closeDialog } from "../shared/interactions/dialog";
import { DangerConfirm } from "../shared/components/DangerConfirm";
import { Dialog } from "../shared/components/Dialog";
import { AddHost, StartScreen } from "../shared/components/StartScreen";
import { hostLabel } from "../shared/state/hostAlias";
import { Firewall } from "../shared/components/Firewall";
import { HostPicker } from "./sidebar/HostPicker";
import { openHosts } from "./sidebar/openHosts";
import { NeedLink, Pairing } from "../screens/devicePairing/Pairing";
import { linkWords } from "../shared/linkWords";
import { setting, startSettings } from "../shared/state/settings";
import { Elsewhere } from "./Elsewhere";
import * as css from "./App.css";
import { createDesktopAway } from "./desktopAway";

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

const ADD_HOST = "PC앱의 모바일 버튼에서 QR이나 링크로 연결하세요.";

/**
 * Only a page that knows other desktops, or reaches its own from afar, says which one it is. With a `caption`,
 * why that one is not there, another can be added: the way out for a page that knows no other.
 */
const Splash = (props: { caption?: string; onRetry?: () => void }) =>
  <StartScreen device={localDesktop && !hasOtherHosts ? undefined : hostLabel(activeHost)} choose={hasOtherHosts ? openHosts : undefined}
    caption={props.caption} retry={props.onRetry}>
    <Show when={props.caption && !localDesktop}><AddHost /></Show>
  </StartScreen>;

/** The webgate gets the desktop's UI, and a host's own page reloads; a desktop's page on another desktop stays as it is. */
const OUTDATED = viaEasy && !globalThis.loomWebgate ? "기기간 버전 동기화를 진행해주세요." : "버전 불일치로 앱 버전 동기화중.";

export function App() {
  let rootEl: HTMLElement | undefined;
  const link = () => hostStatus().link;
  const needLink = () => link() === "offline" && hostStatus().problem === "DENIED";
  const offlineRetryable = () => link() === "offline" && !needLink();
  /** The start screen is up, with its own way to the other desktops. */
  const starting = () => !entered() && (link() === "connecting" || link() === "open" || link() === "outdated" || offlineRetryable());
  const { reconnecting, lost } = createDesktopAway(entered, hostStatus);
  const retry = () => { if (link() === "offline") retryNow(); };
  const caption = () => link() === "outdated" ? OUTDATED
    : link() === "offline" ? linkWords[hostStatus().problem!] ?? "연결에 실패했어요" : undefined;
  const Start = () => <Splash caption={caption()} onRetry={retry} />;

  // Keep the browser status bar color aligned: full black on splash, app surface once MainShell enters.
  createEffect(
    () => [entered() && shellReady() && !addingHost(), setting("appearance.theme")] as const,
    ([inShell, theme]) => {
      const meta = document.querySelector<HTMLMetaElement>('meta[name="theme-color"]');
      if (meta) meta.content = inShell ? (theme === "light" ? lightStartupBackground : startupBackground) : splashBackground;
    },
  );

  // When offline (before or after entering), pulling down from the top retries the host connection first.
  createEffect(offlineRetryable, (active) => {
    if (!active) return;
    const unregister = registerPullRefresh(() => retryNow(), "host");
    if (!entered()) peekPullRefresh();
    return unregister;
  });

  return (
    <main ref={el => { rootEl = el; }} class={css.root}>
      <Switch>
        <Match when={entered()}>
          <Loading fallback={<Splash />}>
            <div class={css.shellStage}>
              <div class={css.topEdge} aria-hidden="true" />
              <MainShell splash={<Splash />} />
            </div>
          </Loading>
        </Match>
        <Match when={link() === "pairing" || link() === "revoked"}>
          <Pairing revoked={link() === "revoked"}/>
        </Match>
        <Match when={needLink()}><NeedLink message={linkWords.DENIED!}/></Match>
        <Match when={true}>
          <Start />
        </Match>
      </Switch>
      <Show when={reconnecting()}>
        <div class={css.reconnectOverlay} onClick={retry}>
          <PrismLoader size="lg" label="연결하는 중" />
        </div>
      </Show>
      <Show when={lost()}><div class={`${themeClass} ${css.over}`}><Start /></div></Show>
      <Show when={entered() && link() === "outdated"}>
        <div class={css.banner} role="status">
          {OUTDATED}
        </div>
      </Show>
      <Show when={link() === "elsewhere"}><Elsewhere /></Show>
      <Show when={hasOtherHosts && !starting() && (!entered() || link() === "outdated" || link() === "elsewhere")}>
        <div class={css.switchHost}><HostPicker /></div>
      </Show>
      <Show when={addingHost()}>
        <div class={`${themeClass} ${css.over}`}><NeedLink message={ADD_HOST} back={() => setAddingHost(() => false)}/></div>
      </Show>
      <Firewall label="다이얼로그"><Dialog /></Firewall>
      <Firewall label="경고 확인"><DangerConfirm /></Firewall>
      <PullRefresh surface={() => rootEl} />
    </main>
  );
}
