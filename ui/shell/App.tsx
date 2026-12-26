import { createEffect, createSignal, lazy, Loading, Match, Show, Switch } from "solid-js";
import { PrismLoader } from "../shared/components/PrismLoader";
import { PullRefresh } from "../shared/components/PullRefresh";
import { peekPullRefresh, registerPullRefresh } from "../shared/interactions/pullRefresh";
import { splashBackground, startupBackground } from "../shared/tokens/startup";
import { themeClass } from "../shared/tokens/theme.css";
import { currentStatus, hostStatus, retryNow, startHost, viaEasy, watchStatus, type Status } from "../services/host";
import { followPageVersion } from "../shared/state/hostNavigation";
import { followExecutions, hasOtherHosts } from "../shared/state/hostDirectory";
import { HostDialog, HostPicker } from "./sidebar/HostPicker";
import { Pairing } from "../screens/devicePairing/Pairing";
import { startSettings } from "../shared/state/settings";
import { NeedLink } from "../screens/devicePairing/EasyLink";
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
/** True once an in-session disconnect lasts longer than the silent grace window. */
const [reconnecting, setReconnecting] = createSignal(false);
let reconnectTimer: number | undefined;

watchStatus((next) => {
  followPageVersion(next);
  if (next.link === "open") {
    if (!viaEasy && next.principal.kind === "device") localStorage.setItem("loom.origin", "paired");
    setEntered(() => true);
  }
  if (next.link === "pairing" || next.link === "revoked") setEntered(() => false);

  clearTimeout(reconnectTimer);
  if (entered() && next.link === "offline") {
    reconnectTimer = window.setTimeout(() => {
      if (entered() && currentStatus().link === "offline") setReconnecting(() => true);
    }, RECONNECT_OVERLAY_DELAY_MS);
  } else {
    setReconnecting(() => false);
  }
});
startHost();
followExecutions();
// The theme sits on the root element, so the page behind the app (an overscroll, a portal) has its colors too.
document.documentElement.classList.add(themeClass);

/** Message shown only when a new Easy Connect QR link is required from the user. */
function needLinkText(problem: Status["problem"]): string | null {
  switch (problem) {
    case "DENIED": return "이 링크로는 연결할 수 없어요. 데스크톱 원격 접근 창에서 새 QR을 받아 다시 열어 주세요.";
    case "NO_TARGET": return "데스크톱 원격 접근 창의 Easy Connect QR을 휴대폰 카메라로 찍어 열어 주세요.";
    default: return null;
  }
}

function Splash(props: { caption?: string; onRetry?: () => void }) {
  return (
    <div class={css.splash} role="status" aria-label={props.caption ?? "불러오는 중"} onClick={() => props.onRetry?.()}>
      <div class={css.splashCenter}>
        <span class={css.logoMark} aria-hidden="true">
          <span class={css.logoGlow} />
        </span>
        <Show when={props.caption}>
          {text => <p class={css.splashCaption}>{text()}</p>}
        </Show>
      </div>
    </div>
  );
}

export function App() {
  let rootEl: HTMLElement | undefined;
  const link = () => hostStatus().link;
  const needLink = () => link() === "offline" ? needLinkText(hostStatus().problem) : null;
  const offlineRetryable = () => link() === "offline" && !needLink();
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
    <main ref={el => { rootEl = el; }} class={css.root}>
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
          <p class={css.notice}>데스크톱 앱과 버전이 달라요. 데스크톱 앱을 업데이트한 뒤 다시 열어 주세요.</p>
        </Match>
        <Match when={needLink()}>{message =>
          <NeedLink message={message()}/>}
        </Match>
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
          데스크톱 앱과 버전이 달라요. 업데이트 후 다시 열어 주세요.
        </div>
      </Show>
      <Show when={hasOtherHosts && (!entered() || reconnecting() || link() === "outdated")}>
        <div class={css.switchHost}><HostPicker /></div>
      </Show>
      <HostDialog />
      <PullRefresh surface={() => rootEl} />
    </main>
  );
}
