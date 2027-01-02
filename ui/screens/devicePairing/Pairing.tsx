import Monitor from "@lucide/solid/icons/monitor";
import X from "@lucide/solid/icons/x";
import { createSignal, onCleanup, Show } from "solid-js";
import { activeHost, call, easyTicket, pairingKey, signIn, viaEasy, type Scope } from "../../services/host";
import { addDesktop } from "../../shared/components/AddDesktop";
import { installGuide } from "../../shared/components/InstallGuide";
import { AddHost, StartScreen } from "../../shared/components/StartScreen";
import { inPhoneBrowser } from "../../shared/platform/installed";
import { openEasyLink } from "../../shared/state/hostNavigation";
import * as css from "./Pairing.css";

/** Adding a desktop, as the webgate shows it: `message` says why one is needed. */
export function NeedLink(props: { message: string; back?: () => void }) {
  return <StartScreen caption={props.message}>{addDesktop(openEasyLink, props.back)}</StartScreen>;
}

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
  CODE_INVALID: viaEasy
    ? "이 QR은 이미 쓰였거나 만료됐어요."
    : "코드가 맞지 않거나 만료됐어요. 데스크톱에서 새 코드를 받아 주세요.",
  BUSY: "잠시 시도가 너무 많았어요. 1분 뒤 다시 해 주세요.",
  REMOTE_OFF: "데스크톱에서 원격 접근이 꺼져 있어요.",
  KEY: "이 브라우저에서 기기 키를 만들 수 없어요. 최신 브라우저로 https 주소에서 다시 열어 주세요.",
  OFFLINE: "데스크톱에 연결되지 않았어요. 다시 연결되면 시도해 주세요.",
  denied: "데스크톱에서 등록을 거절했어요.",
  gone: "요청이 만료됐어요. 다시 시도해 주세요.",
};
const failure = (code: unknown) => FAILURES[String(code)] ?? "등록하지 못했어요. 다시 시도해 주세요.";

function defaultName(): string {
  const agent = navigator.userAgent;
  return /iPad|Macintosh/.test(agent) && navigator.maxTouchPoints > 1 ? "iPad"
    : /iPhone/.test(agent) ? "iPhone" : /Android/.test(agent) ? "Android" : "브라우저";
}

type UserAgentData = { getHighEntropyValues?: (hints: string[]) => Promise<{ model?: string }> };

export function Pairing(props: { revoked: boolean }) {
  /** The QR's ticket, until a request used it up. */
  const [ticket, setTicket] = createSignal(easyTicket);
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
        setTicket(() => null);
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
      const { request } = await call<{ request: string }>("pair_claim", { code: ticket() ?? code(), name: name().trim(), key });
      setCode(() => "");
      wait(request);
    } catch (reason) {
      if (reason === "CODE_INVALID") setTicket(() => null);
      setProblem(() => failure(reason));
    }
  }

  /** Why this device has to register again, if it does. */
  const why = () => problem() || (props.revoked ? "이 기기의 등록이 해제됐어요." : "");
  // Over Easy Connect the webgate has kept a phone's browser out already.
  if (!viaEasy && inPhoneBrowser()) return <>{installGuide("code")}</>;
  return (
    <Show when={!viaEasy || ticket() || waiting()} fallback={<NeedLink message={`${why()} 데스크톱 원격 접근 창에서 새 QR을 받아 주세요.`.trim()}/>}>
      <div class={css.page}>
        <header class={css.head}>
          <h1 class={css.title}>원격 연결</h1>
          <div class={css.brand}>
            <img class={css.icon} src="icons/loom-apple-touch-180.png" alt=""/>
            <span class={css.brandName}>DliteLoom</span>
          </div>
        </header>
        <Show when={why()}><p class={css.danger} role="alert">{why()}</p></Show>
        <Show when={waiting()} fallback={
          <form class={css.card} onSubmit={(event) => void submit(event)}>
            <Show when={!viaEasy}>
              <div class={css.section}>
                <p class={css.hint}>데스크톱의 원격 접근 창에서 6자리 코드를 받아 입력하세요.</p>
                <label class={css.field}>
                  <span class={css.fieldLabel}>등록 코드</span>
                  <input class={`${css.input} ${css.code}`} inputmode="numeric" autocomplete="one-time-code" pattern="[0-9]{6}" maxlength={6}
                    required value={code()} onInput={(event) => setCode(() => event.currentTarget.value.replace(/\D/g, "").slice(0, 6))}/>
                </label>
              </div>
              <div class={css.divider} aria-hidden="true"/>
            </Show>
            <div class={css.section}>
              <label class={css.field}>
                <span class={css.fieldLabel}>기기 이름 설정</span>
                <input class={css.input} maxlength={40} required value={name()} onInput={(event) => { nameEdited = true; setName(() => event.currentTarget.value); }}/>
              </label>
              <button class={css.primary} type="submit" disabled={(!viaEasy && code().length !== 6) || !name().trim()}>등록 요청</button>
            </div>
          </form>
        }>
          <div class={css.waitCard}>
            <button class={css.close} type="button" aria-label="취소" onClick={() => wait(null)}>
              <X class={css.closeIcon}/>
            </button>
            <div class={css.radar} aria-hidden="true">
              <span class={css.ring}/>
              <span class={css.ringDelay}/>
              <span class={css.orb}><Monitor class={css.waitIcon}/></span>
            </div>
            <div class={css.waitCopy}>
              <p class={css.waitText}>데스크톱에서 승인을 기다리는 중</p>
              <p class={css.waitSub}>데스크톱 화면에서 이 기기를 승인해 주세요</p>
            </div>
          </div>
        </Show>
        <AddHost />
      </div>
    </Show>
  );
}
