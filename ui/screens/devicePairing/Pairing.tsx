import { createSignal, For, Match, onCleanup, Show, Switch } from "solid-js";
import { activeHost, call, easyShareLink, easyTicket, pairingKey, signIn, viaEasy, type Scope } from "../../services/host";
import { LinkPaste } from "./EasyLink";
import { installWay, watchInstall, type InstallWay } from "../../shared/platform/install";
import * as css from "./Pairing.css";

// Registering this device: the desktop shows a 6-digit code (or, over Easy Connect, the QR link
// carries a one-time ticket in its place), the device sends it with its name, and waits until
// someone at the desktop approves. The device sends the public half of its key with the code;
// the private half never leaves this browser. The host decides everything; this screen only
// carries the code and the key there and the device id back.

type Collected =
  | { state: "waiting" }
  | { state: "approved"; device: string; scope: Scope }
  | { state: "denied" }
  | { state: "gone" };

const WAITING_KEY = "loom.pairing." + activeHost.id;
const POLL_MS = 2000;
/** A check with no answer by then is asked again (the link may have dropped without notice). */
const POLL_WAIT_MS = 10000;

const FAILURES: Record<string, string> = {
  CODE_INVALID: easyTicket
    ? "이 QR 링크는 이미 쓰였거나 만료됐어요. 데스크톱에서 새 QR을 받아 다시 열어 주세요."
    : "코드가 맞지 않거나 만료됐어요. 데스크톱에서 새 코드를 받아 주세요.",
  BUSY: "잠시 시도가 너무 많았어요. 1분 뒤 다시 해 주세요.",
  REMOTE_OFF: "데스크톱에서 원격 접근이 꺼져 있어요.",
  KEY: "이 브라우저에서 기기 키를 만들 수 없어요. 최신 브라우저로 https 주소에서 다시 열어 주세요.",
  OFFLINE: "데스크톱에 연결되지 않았어요. 다시 연결되면 시도해 주세요.",
  denied: "데스크톱에서 등록을 거절했어요.",
  gone: "요청이 만료됐어요. 새 코드로 다시 시도해 주세요.",
};
const failure = (code: unknown) => FAILURES[String(code)] ?? "등록하지 못했어요. 다시 시도해 주세요.";

function defaultName(): string {
  const agent = navigator.userAgent;
  return /iPad|Macintosh/.test(agent) && navigator.maxTouchPoints > 1 ? "iPad"
    : /iPhone/.test(agent) ? "iPhone" : /Android/.test(agent) ? "Android" : "브라우저";
}

type UserAgentData = { getHighEntropyValues?: (hints: string[]) => Promise<{ model?: string }> };

export function Pairing(props: { revoked: boolean }) {
  const [way, setWay] = createSignal<InstallWay>(installWay());
  const [here, setHere] = createSignal(false);
  const [code, setCode] = createSignal("");
  const [name, setName] = createSignal(defaultName());
  let nameEdited = false;
  const uaData = (navigator as Navigator & { userAgentData?: UserAgentData }).userAgentData;
  void uaData?.getHighEntropyValues?.(["model"]).then(({ model }) => {
    const trimmed = model?.trim();
    if (trimmed && !nameEdited) setName(() => trimmed);
  }).catch(() => {});
  const [problem, setProblem] = createSignal("");
  const resumed = sessionStorage.getItem(WAITING_KEY);
  const [waiting, setWaiting] = createSignal<string | null>(resumed);
  onCleanup(watchInstall((next) => setWay(() => next)));

  let timer: number | undefined;
  onCleanup(() => clearTimeout(timer));

  function wait(request: string | null) {
    clearTimeout(timer);
    if (request) sessionStorage.setItem(WAITING_KEY, request); else sessionStorage.removeItem(WAITING_KEY);
    setWaiting(() => request);
    if (request) timer = window.setTimeout(() => void poll(request), POLL_MS);
  }

  async function poll(request: string) {
    let answer: Collected;
    try {
      answer = await Promise.race([
        call<Collected>("pair_collect", { request }),
        new Promise<never>((_, reject) => setTimeout(() => reject("TIMEOUT"), POLL_WAIT_MS)),
      ]);
    }
    catch { wait(request); return; }
    switch (answer.state) {
      case "waiting": wait(request); return;
      case "approved":
        wait(null);
        void navigator.storage?.persist?.();
        void signIn(answer.device);
        return;
      default:
        wait(null);
        setProblem(() => failure(answer.state));
    }
  }
  // Picks a pending request back up after a reload; the signals already hold it.
  if (resumed) timer = window.setTimeout(() => void poll(resumed), POLL_MS);

  async function submit(event: SubmitEvent) {
    event.preventDefault();
    setProblem(() => "");
    try {
      const key = await pairingKey().catch(() => { throw "KEY"; });
      const { request } = await call<{ request: string }>("pair_claim", { code: easyTicket ?? code(), name: name().trim(), key });
      setCode(() => "");
      wait(request);
    } catch (reason) { setProblem(() => failure(reason)); }
  }

  const pairing = () => way().kind === "installed" || way().kind === "none" || here();
  const [copied, setCopied] = createSignal(false);
  async function copyLink() {
    try { await navigator.clipboard.writeText(easyShareLink!); setCopied(() => true); }
    catch { setProblem(() => "링크를 복사하지 못했어요."); }
  }

  return (
    <div class={css.page}>
      <div class={css.card}>
        <h1>DliteLoom 원격 연결</h1>
        <Show when={props.revoked}><p class={css.danger}>이 기기의 등록이 해제됐어요. 다시 등록해 주세요.</p></Show>
        <Show when={!pairing()}>
          <div class={css.section}>
            <h2>먼저 홈 화면에 추가하세요</h2>
            <p>홈 화면 앱에서 등록해야 다음에도 로그인이 유지돼요.</p>
            <Switch>
              <Match when={way().kind === "prompt" && way()}>{(prompt) => (
                <button class={css.primary} onClick={() => void (prompt() as Extract<InstallWay, { kind: "prompt" }>).install()}>
                  홈 화면에 추가
                </button>
              )}</Match>
              <Match when={way().kind === "manual" && way()}>{(manual) => (
                <ol><For each={(manual() as Extract<InstallWay, { kind: "manual" }>).steps}>{(step) => <li>{step}</li>}</For></ol>
              )}</Match>
            </Switch>
            <Show when={easyShareLink}>
              <p>홈 화면 앱을 처음 열었을 때 연결 링크를 물으면, 여기서 복사한 링크를 붙여 넣으세요(5분 안에).</p>
              <button onClick={() => void copyLink()}>{copied() ? "복사했어요" : "연결 링크 복사"}</button>
            </Show>
            <button onClick={() => setHere(() => true)}>이 브라우저에서 등록</button>
          </div>
        </Show>
        <Show when={pairing() && viaEasy && !easyTicket && !waiting()}>
          <p>데스크톱 원격 접근 창에서 새 QR을 받아 휴대폰으로 열거나, 그 페이지에서 복사한 연결 링크를 붙여 넣으세요.</p>
          <LinkPaste/>
        </Show>
        <Show when={pairing() && (!viaEasy || easyTicket || waiting())}>
          <Show when={waiting()} fallback={
            <form class={css.form} onSubmit={(event) => void submit(event)}>
              <Show when={!easyTicket} fallback={<p>이 기기의 이름을 정하고 등록을 요청하세요. 데스크톱에서 승인하면 연결돼요.</p>}>
                <p>데스크톱의 원격 접근 창에서 6자리 코드를 받아 입력하세요.</p>
                <label>등록 코드
                  <input class={css.code} inputmode="numeric" autocomplete="one-time-code" pattern="[0-9]{6}" maxlength={6}
                    required value={code()} onInput={(event) => setCode(() => event.currentTarget.value.replace(/\D/g, "").slice(0, 6))}/>
                </label>
              </Show>
              <label>기기 이름
                <input maxlength={40} required value={name()} onInput={(event) => { nameEdited = true; setName(() => event.currentTarget.value); }}/>
              </label>
              <button class={css.primary} type="submit" disabled={(!easyTicket && code().length !== 6) || !name().trim()}>등록 요청</button>
            </form>
          }>
            <p>데스크톱에서 승인을 기다리는 중이에요…</p>
            <button onClick={() => wait(null)}>취소</button>
          </Show>
        </Show>
        <Show when={problem()}><p class={css.danger} role="alert">{problem()}</p></Show>
      </div>
    </div>
  );
}
