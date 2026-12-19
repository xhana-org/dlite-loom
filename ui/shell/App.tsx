import { createSignal, lazy, Loading, Match, Show, Switch } from "solid-js";
import { themeClass } from "../shared/tokens/theme.css";
import { currentStatus, retryNow, startHost, viaEasy, watchStatus, type Status } from "../services/host";
import { Pairing } from "../screens/devicePairing/Pairing";
import { startSettings } from "../shared/state/settings";
import { NeedLink } from "../screens/devicePairing/EasyLink";
import * as css from "./App.css";

// The main shell loads only once the host has let this page in: its screens call the host as they
// start, which a device that is not paired yet may not do. It mounts with the host's settings in.
const MainShell = lazy(() => Promise.all([import("./MainShell"), startSettings()]).then(([shell]) => shell), { export: "MainShell" });

// The connection state lives outside any component: the host reports it from its own callbacks,
// and a component may not write signals while it is being created.
const [status, setStatus] = createSignal(currentStatus());
/** Signed in at least once since the last pairing; the workspace then stays up across drops. */
const [entered, setEntered] = createSignal(false);
watchStatus((next) => {
  setStatus(() => next);
  if (next.link === "open") setEntered(() => true);
  if (next.link === "pairing" || next.link === "revoked") setEntered(() => false);
});
startHost();
// The theme sits on the root element, so the page behind the app (an overscroll, a portal) has its colors too.
document.documentElement.classList.add(themeClass);

/** Why Easy Connect is not getting through, in words; null for an ordinary drop. */
function problemText(problem: Status["problem"]): string | null {
  switch (problem) {
    case "NO_ROUTE": return "휴대폰과 데스크톱이 직접 연결되지 않아요(회사·공용 네트워크 등). 같은 Wi‑Fi에서 다시 열거나, 데스크톱 원격 접근 창의 Private Connect(Tailscale)를 써 주세요.";
    case "NO_RELAY": return "연결을 주선하는 중계(Nostr relay)에 닿지 않아요. 인터넷 연결을 확인해 주세요.";
    case "NO_ANSWER": return "데스크톱이 응답하지 않아요. 데스크톱 앱과 Easy Connect가 켜져 있는지 확인해 주세요.";
    case "REMOTE_OFF": return "데스크톱에서 Easy Connect가 꺼져 있어요.";
    case "DENIED": return "이 링크로는 연결할 수 없어요. 데스크톱 원격 접근 창에서 새 QR을 받아 다시 열어 주세요.";
    case "BUSY": return "데스크톱에 연결 시도가 몰렸어요. 잠시 뒤 다시 연결해요.";
    case "NO_TARGET": return "데스크톱 원격 접근 창의 Easy Connect QR을 휴대폰 카메라로 찍어 열어 주세요.";
    case null: return null;
    default: return "데스크톱에 연결하지 못했어요. 다시 시도하는 중…";
  }
}

export function App() {
  const link = () => status().link;
  return (
    <main class={css.root}>
      <Switch>
        <Match when={entered()}>
          <Loading fallback={<p class={css.notice}>불러오는 중…</p>}>
            <MainShell/>
          </Loading>
        </Match>
        <Match when={link() === "pairing" || link() === "revoked"}>
          <Pairing revoked={link() === "revoked"}/>
        </Match>
        <Match when={link() === "outdated"}>
          <p class={css.notice}>데스크톱 앱과 버전이 달라요. 데스크톱 앱을 업데이트한 뒤 다시 열어 주세요.</p>
        </Match>
        <Match when={link() === "offline" && (status().problem === "NO_TARGET" || status().problem === "DENIED")}>
          <NeedLink message={problemText(status().problem)!}/>
        </Match>
        <Match when={link() === "offline"}>
          <p class={css.notice}>{problemText(status().problem) ?? "데스크톱에 연결할 수 없어요. 다시 연결하는 중…"}</p>
          <Show when={viaEasy}><p class={css.notice}><button class={css.retry} onClick={retryNow}>지금 다시 연결</button></p></Show>
        </Match>
        <Match when={true}>
          <p class={css.notice}>연결하는 중…</p>
        </Match>
      </Switch>
      <Show when={entered() && (link() === "offline" || link() === "outdated")}>
        <div class={css.banner} role="status">
          {link() === "outdated" ? "데스크톱 앱과 버전이 달라요. 업데이트 후 다시 열어 주세요." : problemText(status().problem) ?? "연결이 끊겼어요. 다시 연결하는 중…"}
          <Show when={viaEasy && link() === "offline"}> <button class={css.retry} onClick={retryNow}>다시 연결</button></Show>
        </div>
      </Show>
    </main>
  );
}
