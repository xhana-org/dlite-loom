import { createSignal, lazy, Loading, Match, Show, Switch } from "solid-js";
import logo from "../shared/dlite-loom.png";
import { PrismLoader } from "../shared/components/PrismLoader";
import { themeClass } from "../shared/tokens/theme.css";
import { currentStatus, retryNow, startHost, viaEasy, watchStatus, type Status } from "../services/host";
import { Pairing } from "../screens/devicePairing/Pairing";
import { startSettings } from "../shared/state/settings";
import { NeedLink } from "../screens/devicePairing/EasyLink";
import * as css from "./App.css";

// The main shell loads only once the host has let this page in: its screens call the host as they
// start, which a device that is not paired yet may not do. It mounts with the host's settings in.
const MainShell = lazy(() => Promise.all([import("./MainShell"), startSettings()]).then(([shell]) => shell), { export: "MainShell" });

/** Brief drops reconnect silently without flashing an overlay. */
const RECONNECT_OVERLAY_DELAY_MS = 600;

// The connection state lives outside any component: the host reports it from its own callbacks,
// and a component may not write signals while it is being created.
const [status, setStatus] = createSignal(currentStatus());
/** Signed in at least once since the last pairing; the workspace then stays up across drops. */
const [entered, setEntered] = createSignal(false);
/** True once an in-session disconnect lasts longer than the silent grace window. */
const [reconnecting, setReconnecting] = createSignal(false);
let reconnectTimer: number | undefined;

watchStatus((next) => {
  setStatus(() => next);
  if (next.link === "open") setEntered(() => true);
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

function Splash(props: { onRetry?: () => void }) {
  return (
    <div class={css.splash} role="status" aria-label="불러오는 중" onClick={() => props.onRetry?.()}>
      <span class={css.logoMark} aria-hidden="true">
        <img class={css.logoBase} src={logo} alt="" draggable={false} />
        <span class={css.logoGlow} />
      </span>
    </div>
  );
}

export function App() {
  const link = () => status().link;
  const needLink = () => link() === "offline" ? needLinkText(status().problem) : null;
  const retryIfEasy = () => { if (viaEasy && link() === "offline") retryNow(); };

  return (
    <main class={css.root}>
      <Switch>
        <Match when={entered()}>
          <Loading fallback={<Splash />}>
            <MainShell/>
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
          <Splash onRetry={retryIfEasy} />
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
    </main>
  );
}
