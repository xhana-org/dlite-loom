import FolderOpen from "@lucide/solid/icons/folder-open";
import Puzzle from "@lucide/solid/icons/puzzle";
import Star from "@lucide/solid/icons/star";
import { createEffect, createSignal, For, onSettled, Show } from "solid-js";
import { listPlugins, pluginView, savePluginData, type PluginCatalog, type PluginDocument } from "../../../services/plugins";
import { isPinnedOnHome, toggleHomeItem } from "../state/bookmarks";
import { pluginIconOf, syncPluginIcons } from "../state/pluginIcons";
import { pluginStateOf, togglePlugin } from "../state/pluginScripts";
import { subscribePlugin } from "../state/pluginSubscription";
import { vars } from "../../../shared/tokens/theme.css";
import { openAddress } from "../state/views";
import * as css from "./PluginView.css";

const errors: Record<string, string> = {
  PLUGIN_WATCH: "데이터 파일을 감시할 수 없어요. 새로 고침해 주세요.",
  PLUGIN_INACTIVE: "데이터 구독을 복구하지 못했습니다. 플러그인을 새로 고침해 주세요.",
  PLUGIN_NAME: "플러그인 이름은 영어 소문자로 시작하고 소문자, 숫자, -만 쓸 수 있어요.",
  PLUGIN_MISSING: "설치 폴더에 index.html 또는 plugin.toml이 있는지 확인하세요.",
  PLUGIN_READ: "플러그인 파일을 읽을 수 없어요.",
  PLUGIN_FORMAT: "UTF-8 파일로 저장하세요.",
  PLUGIN_MANIFEST: "plugin.toml의 형식이 잘못되어 데이터와 스크립트를 쓸 수 없습니다.",
  PLUGIN_UNDECLARED: "plugin.toml의 [[data]]에 없는 파일입니다.",
  PLUGIN_SYNTAX: "데이터 파일의 JSONC 문법이 잘못되어 갱신하지 못했습니다.",
  DENIED: "플러그인을 열려면 관리 권한이 필요합니다.",
  OFFLINE: "호스트에 연결한 뒤 새로 고침하세요.",
};

/** What keeps the plugin from doing all it says. */
function idle(name: string): string {
  const state = pluginStateOf(name);
  if (!state) return "";
  if (state.problem) return errors[state.problem] ?? "plugin.toml을 읽을 수 없습니다.";
  if (!state.known) return "새 플러그인입니다. 탭의 버튼을 눌러 실행하거나 검토하세요.";
  const failed = state.scripts.find(s => s.failed);
  if (failed) return `${failed.run}을(를) 실행하지 못했습니다. 실행할 프로그램이 설치되어 있는지 확인하세요.`;
  const ended = state.scripts.find(s => s.code !== null);
  return !ended ? "" : ended.code ? `${ended.run}이(가) 오류로 종료되었습니다(코드 ${ended.code}). 탭의 실행 버튼으로 다시 켤 수 있습니다.`
    : `${ended.run}이(가) 끝났습니다. 탭의 실행 버튼으로 다시 켤 수 있습니다.`;
}
function problem(name: string, stage: "view" | "data", e: unknown) {
  const code = typeof e === "string" && /^[A-Z_]+$/.test(e) ? e : e instanceof Error ? e.name : "UNKNOWN";
  if (import.meta.env.DEV) console.warn("[plugin]", name, stage, code);
  return errors[code] ?? `플러그인을 열 수 없어요. (${stage} · ${code})`;
}

export function PluginView(props: { name: string; session: string | null; workspace: string | null; active: boolean; onOpen: (name: string) => void }) {
  const [catalog, setCatalog] = createSignal<PluginCatalog | null>(null);
  const [view, setView] = createSignal<PluginDocument | null>(null);
  const [error, setError] = createSignal("");
  const name = props.name;
  onSettled(() => {
    let stopped = false;
    async function load() {
      try {
        if (name) {
          const document = await pluginView(name);
          if (!stopped) setView(() => document);
        } else {
          const list = await listPlugins();
          if (!stopped) {
            syncPluginIcons(list.icons);
            setCatalog(() => list);
          }
        }
      } catch (e) {
        if (!stopped) setError(() => problem(name, "view", e));
      }
    }
    void load();
    return () => { stopped = true; };
  });
  return <Show when={view()} fallback={
    <div class={css.list}>
      <Show when={catalog()} fallback={
        <><strong>{error() || "불러오는 중…"}</strong>
          <Show when={error() && name}><button type="button" onClick={() => props.onOpen("")}>플러그인 목록</button></Show>
        </>
      }>{list =>
        <>
          <div class={css.header}>
            <strong class={css.heading}>설치된 플러그인</strong>
            <span class={css.count}>{list().names.length}</span>
          </div>
          <div class={css.cards}>
            <For each={list().names} fallback={
              <p class={css.empty}>설치된 플러그인이 없습니다.</p>
            }>{item => {
              const addr = `plugin/${item}`;
              const pinned = () => isPinnedOnHome(addr);
              const iconUrl = () => list().icons?.[item] ?? pluginIconOf(item);
              const running = () => pluginStateOf(item)?.scripts.some(s => s.running) ?? false;
              return (
                <div class={css.card}>
                  <button type="button" class={css.cardOpen} onClick={() => props.onOpen(item)}>
                    <span class={css.cardIconWrap} aria-hidden="true">
                      <span class={css.cardIcon} data-image={iconUrl() ? "yes" : undefined}>
                        <Show when={iconUrl()} fallback={<Puzzle />}>{url =>
                          <img class={css.cardIconImg} src={url()} alt="" draggable={false} />}
                        </Show>
                      </span>
                      <Show when={running()}><span class={css.liveDot} /></Show>
                    </span>
                    <span class={css.cardMeta}>
                      <span class={css.cardName}>{item}</span>
                      <span class={css.cardAddr}>{addr}</span>
                    </span>
                  </button>
                  <button type="button" class={css.pinBtn}
                    data-pinned={pinned() ? "yes" : undefined}
                    aria-pressed={pinned() ? "true" : "false"}
                    aria-label={pinned() ? "홈 화면에서 제거" : "홈 화면에 고정"}
                    data-tip={pinned() ? "홈 화면에서 제거" : "홈 화면에 고정"}
                    onClick={() => void toggleHomeItem({ title: item, address: addr })}>
                    <Star aria-hidden="true" />
                  </button>
                </div>
              );
            }}</For>
          </div>
          <button type="button" class={css.folderBtn}
            data-tip="탐색기에서 플러그인 폴더 열기"
            onClick={() => openAddress(list().directory)}>
            <FolderOpen aria-hidden="true" />
            <code class={css.path}>{list().directory}</code>
          </button>
        </>}
      </Show>
    </div>
  }>{document =>
    <Show when={document().html !== null} fallback={<Scripts name={name} />}>
      <Show when={props.active}><Frame name={name} session={props.session} workspace={props.workspace} html={document().html!} data={document().data} /></Show>
    </Show>}
  </Show>;
}

const WHILE = { view: "화면이 열려 있는 동안", placed: "놓인 세션이 열려 있는 동안", app: "앱이 켜져 있는 동안", call: "요청마다 한 번" };

/** A plugin with nothing to show: what of it runs. */
function Scripts(props: { name: string }) {
  const state = () => pluginStateOf(props.name);
  const running = () => state()?.scripts.some(s => s.running) ?? false;
  return <div class={css.list}>
    <strong>{props.name}</strong>
    <span>화면이 없는 플러그인입니다.</span>
    <For each={state()?.scripts ?? []}>{script =>
      <span>{script.run} · {WHILE[script.while]}{script.while === "call" ? "" : script.running ? " · 실행 중" : " · 꺼짐"}</span>}
    </For>
    <Show when={idle(props.name)}>{text => <span role="status">{text()}</span>}</Show>
    <Show when={state() && (!state()!.known || state()!.scripts.some(s => s.while !== "call"))}>
      <button type="button" class={css.item} onClick={() => togglePlugin(props.name)}>{running() ? "정지" : "실행"}</button>
    </Show>
  </div>;
}

/** A finger in the frame's document. */
type FrameTouch = { id: number; x: number; y: number; screenX: number; screenY: number };
/** What the frame tells: its document is up, the user came in, a touch, a data file to keep, or an address to open. */
type FrameMessage =
  | { kind: "ready" }
  | { kind: "save"; file: string; text: string }
  | { kind: "open"; address: string }
  | { kind: "focus" }
  | { kind: "touch"; type: string; timeStamp?: number; touches: FrameTouch[]; scrolled?: boolean };

/** Repeats the frame's touches on the frame element, so the pages around it handle them like any other.
 * They follow the finger on the screen: the frame moves under it as the page slides. */
function repeatTouches(frame: () => HTMLIFrameElement) {
  const origins = new Map<number, { x: number; y: number }>();
  return ({ type, timeStamp, touches, scrolled }: Extract<FrameMessage, { kind: "touch" }>) => {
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
    if (typeof timeStamp === "number") Object.defineProperty(event, "timeStamp", { value: timeStamp });
    frame().dispatchEvent(event);
  };
}

/** The view runs on as `session` changes; only its values do. */
function Frame(props: { name: string; session: string | null; workspace: string | null; html: string; data: string[] }) {
  const [error, setError] = createSignal("");
  const [ready, setReady] = createSignal(false);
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
    }, scheme: style.colorScheme });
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
      else if (data.kind === "open") void open(data.address);
      else if (data.kind === "save") void save(data.file, data.text);
      else if (data.kind === "ready") {
        clearTimeout(timeout);
        setError(() => "");
        theme();
        setReady(() => true);
      }
    };
    child.postMessage(props.html, "*", [channel.port2]);
  }
  const at = () => ({ session: props.session, workspace: props.workspace });
  async function save(file: string, text: string) {
    let error: string | null = null;
    try { await savePluginData({ name: props.name, file, ...at() }, text); }
    catch (e) { error = String(e); }
    channel.port1.postMessage({ kind: "saved", file, error });
  }
  /** Only right after the user pressed something in the view: it opens nothing by itself. */
  async function open(address: string) {
    const pressed = document.activeElement === frame && (navigator.userActivation?.isActive ?? true);
    const error = pressed ? await openAddress(address) : "NOT_PRESSED";
    channel.port1.postMessage({ kind: "opened", address, error });
  }
  onSettled(() => {
    document.addEventListener("visibilitychange", visibility);
    const observer = new MutationObserver(theme);
    observer.observe(document.documentElement, { attributes: true, attributeFilter: ["class", "style", "data-theme"] });
    const scheme = matchMedia("(prefers-color-scheme: dark)");
    scheme.addEventListener("change", theme);
    // The colors are read where the frame stands; a new place comes with a new size and may give its own.
    let placed = false;
    const place = new ResizeObserver(() => { if (placed) theme(); placed = true; });
    place.observe(frame);
    return () => {
      place.disconnect();
      observer.disconnect();
      scheme.removeEventListener("change", theme);
      document.removeEventListener("visibilitychange", visibility);
      clearTimeout(timeout);
      channel.port1.close();
      channel.port2.close();
    };
  });
  createEffect(() => visible() && ready() ? props.data.map(file => ({ name: props.name, file, ...at() })) : [], sources => {
    const problems = new Map<string, string>();
    const releases = sources.map(source => subscribePlugin(source, {
      deliver: value => channel.port1.postMessage({ kind: "snapshot", file: source.file, value }),
      status: e => {
        problems.set(source.file, !e ? "" : e === "PLUGIN_MISSING" ? source.file + " 파일을 기다리고 있습니다." : problem(source.name, "data", e));
        setError(() => [...problems.values()].find(Boolean) ?? "");
      },
    }));
    return () => { for (const release of releases) release(); };
  });
  return <>
    <iframe ref={frame} title={props.name} class={css.frame} sandbox="allow-scripts" referrerpolicy="no-referrer"
      onLoad={connect} src="./ui/screens/session/preview/plugin-frame.html" />
    <Show when={idle(props.name) || error()}>{text => <div class={css.notice} role="status">{text()}</div>}</Show>
  </>;
}
