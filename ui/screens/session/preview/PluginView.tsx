import { createEffect, createSignal, For, onSettled, Show } from "solid-js";
import { listPlugins, pluginView, type PluginCatalog } from "../../../services/plugins";
import { collectorOf, reports } from "../state/pluginCollectors";
import { placedHere } from "../state/views";
import { subscribePlugin } from "../state/pluginSubscription";
import { vars } from "../../../shared/tokens/theme.css";
import * as css from "./PluginView.css";

const errors: Record<string, string> = {
  PLUGIN_WATCH: "데이터 파일을 감시할 수 없어요. 새로 고침해 주세요.",
  PLUGIN_LIMIT: "동시에 감시할 수 있는 파일 수를 초과했습니다.",
  PLUGIN_NAME: "플러그인 이름은 영어 소문자로 시작하고 소문자, 숫자, -만 쓸 수 있어요.",
  PLUGIN_LINK: "바로가기나 연결된 경로는 열 수 없어요.",
  PLUGIN_MISSING: "설치 폴더와 index.html 파일을 확인하세요.",
  PLUGIN_READ: "플러그인 파일을 읽을 수 없어요.",
  PLUGIN_LARGE: "파일 크기 제한을 넘었어요. HTML은 2 MiB, JSONC는 256 KiB까지 지원합니다.",
  PLUGIN_FORMAT: "UTF-8 파일로 저장하세요.",
  PLUGIN_SYNTAX: "데이터 파일의 JSONC 문법이 잘못되어 갱신하지 못했습니다.",
  DENIED: "플러그인을 열려면 관리 권한이 필요합니다.",
  OFFLINE: "호스트에 연결한 뒤 새로 고침하세요.",
};

/** Why the data stands still, when the collector does not run. */
function idle(name: string): string {
  const state = collectorOf(name);
  if (state?.kind === "review" && !state.runs) return "승인하지 않은 사용법이나 데이터 주석이 있습니다. 탭의 버튼을 눌러 확인하세요.";
  if (state?.kind === "review") return "실행을 승인하지 않아 데이터가 갱신되지 않습니다. 탭의 실행 버튼을 누르세요.";
  if (reports(name) && !placedHere(name)) return "견본 값입니다. 역할이 있는 세션에 고정하면 그 에이전트가 값을 씁니다.";
  if (state?.kind !== "stopped") return "";
  return state.code ? `스크립트가 오류로 종료되었습니다(코드 ${state.code}). 탭의 실행 버튼으로 다시 켤 수 있습니다.`
    : "스크립트가 꺼져 있습니다. 탭의 실행 버튼으로 켤 수 있습니다.";
}
const problem = (e: unknown) => errors[String(e)] ?? "플러그인을 열 수 없어요.";

export function PluginView(props: { name: string; session: string | null; active: boolean; onOpen: (name: string) => void }) {
  const [catalog, setCatalog] = createSignal<PluginCatalog | null>(null);
  const [html, setHtml] = createSignal<string | null>(null);
  const [error, setError] = createSignal("");
  const name = props.name;
  onSettled(() => {
    let stopped = false;
    async function load() {
      try {
        if (name) {
          const document = await pluginView(name);
          if (!stopped) setHtml(() => document);
        } else {
          const list = await listPlugins();
          if (!stopped) setCatalog(() => list);
        }
      } catch (e) {
        if (!stopped) setError(() => problem(e));
      }
    }
    void load();
    return () => { stopped = true; };
  });
  return <Show when={html() !== null} fallback={
    <div class={css.list}>
      <Show when={catalog()} fallback={
        <><strong>{error() || "불러오는 중…"}</strong>
          <Show when={error() && name}><button type="button" onClick={() => props.onOpen("")}>플러그인 목록</button></Show>
        </>
      }>{list =>
        <>
          <strong>플러그인</strong>
          <For each={list().names} fallback={<span>설치된 플러그인이 없습니다.</span>}>{item =>
            <button type="button" class={css.item} onClick={() => props.onOpen(item)}>plugin/{item}</button>}
          </For>
          <span>아래 위치에 이름별 폴더를 만들고 index.html을 넣은 뒤 새로 고침하세요.</span>
          <code class={css.path}>{list().directory}</code>
        </>}
      </Show>
    </div>
  }>
    <Show when={props.active}><Frame name={name} session={props.session} html={html()!} /></Show>
  </Show>;
}

/** A finger in the frame's document. */
type FrameTouch = { id: number; x: number; y: number; screenX: number; screenY: number };
/** What the frame tells: its document is up and names its data file, the user came in, or a touch. */
type FrameMessage =
  | { kind: "ready"; data: string | null }
  | { kind: "focus" }
  | { kind: "touch"; type: string; touches: FrameTouch[]; scrolled?: boolean };

/** Repeats the frame's touches on the frame element, so the pages around it handle them like any other.
 * They follow the finger on the screen: the frame moves under it as the page slides. */
function repeatTouches(frame: () => HTMLIFrameElement) {
  const origins = new Map<number, { x: number; y: number }>();
  return ({ type, touches, scrolled }: Extract<FrameMessage, { kind: "touch" }>) => {
    for (const id of origins.keys()) if (!touches.some(t => t.id === id)) origins.delete(id);
    const repeated = touches.map(t => {
      let origin = origins.get(t.id);
      if (!origin) {
        const box = frame().getBoundingClientRect();
        origin = { x: box.left + t.x - t.screenX, y: box.top + t.y - t.screenY };
        origins.set(t.id, origin);
      }
      return { identifier: t.id, target: frame(), clientX: origin.x + t.screenX, clientY: origin.y + t.screenY };
    });
    // Not every browser lets a page make a TouchEvent; the listeners read only its touches.
    const event = new Event(type, { bubbles: true, cancelable: true });
    Object.defineProperty(event, "touches", { value: repeated });
    Object.defineProperty(event, "frameScrolled", { value: scrolled });
    frame().dispatchEvent(event);
  };
}

/** The view runs on as `session` changes; only its values do. */
function Frame(props: { name: string; session: string | null; html: string }) {
  const [error, setError] = createSignal("");
  const [file, setFile] = createSignal<string | null>(null);
  const [visible, setVisible] = createSignal(document.visibilityState === "visible");
  const visibility = () => setVisible(() => document.visibilityState === "visible");
  const channel = new MessageChannel();
  let frame!: HTMLIFrameElement;
  const touch = repeatTouches(() => frame);
  const theme = () => {
    const style = getComputedStyle(frame);
    const read = (token: string) => style.getPropertyValue(token.slice(4, -1)).trim();
    const { bg, text, accent, surface, textMuted, border } = vars.color;
    channel.port1.postMessage({ kind: "theme", colors: {
      bg: read(bg), fg: read(text), accent: read(accent), surface: read(surface),
      muted: read(textMuted), border: read(border),
    } });
  };
  let sent = false;
  let timeout = 0;

  function connect(event: Event & { currentTarget: HTMLIFrameElement }) {
    const child = event.currentTarget.contentWindow;
    if (sent || !child) return;
    sent = true;
    timeout = window.setTimeout(() => setError(() => "플러그인이 응답하지 않습니다."), 5000);
    channel.port1.onmessage = ({ data }: MessageEvent<FrameMessage>) => {
      if (data.kind === "focus") frame.dispatchEvent(new FocusEvent("focusin", { bubbles: true }));
      else if (data.kind === "touch") touch(data);
      else {
        clearTimeout(timeout);
        setError(() => "");
        theme();
        if (typeof data.data === "string") setFile(() => data.data);
      }
    };
    child.postMessage(props.html, "*", [channel.port2]);
  }
  onSettled(() => {
    document.addEventListener("visibilitychange", visibility);
    const observer = new MutationObserver(theme);
    observer.observe(document.documentElement, { attributes: true, attributeFilter: ["class", "style", "data-theme"] });
    const scheme = matchMedia("(prefers-color-scheme: dark)");
    scheme.addEventListener("change", theme);
    return () => {
      observer.disconnect();
      scheme.removeEventListener("change", theme);
      document.removeEventListener("visibilitychange", visibility);
      clearTimeout(timeout);
      channel.port1.close();
      channel.port2.close();
    };
  });
  createEffect(() => ({ name: props.name, file: visible() ? file() : null, session: props.session }), ({ name, file, session }) => {
    if (!file) return;
    return subscribePlugin({ name, file, session }, {
      deliver: value => channel.port1.postMessage({ kind: "snapshot", value }),
      status: e => setError(() => !e ? "" :
        e === "PLUGIN_MISSING" ? file + " 파일을 기다리고 있습니다." : problem(e)),
    });
  });
  return <>
    <iframe ref={frame} title={props.name} class={css.frame} sandbox="allow-scripts" referrerpolicy="no-referrer"
      onLoad={connect} src="./ui/screens/session/preview/plugin-frame.html" />
    <Show when={idle(props.name) || error()}>{text => <div class={css.notice} role="status">{text()}</div>}</Show>
  </>;
}
