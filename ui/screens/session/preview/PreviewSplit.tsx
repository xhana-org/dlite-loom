import { dragSource, dropZone } from "../../../shared/interactions/drag";
import { canPullFrom, followHorizontalDrag, settlesOpen } from "../../../shared/interactions/horizontalPull";
import ArrowLeft from "@lucide/solid/icons/arrow-left";
import ArrowRight from "@lucide/solid/icons/arrow-right";
import Box from "@lucide/solid/icons/box";
import ChevronLeft from "@lucide/solid/icons/chevron-left";
import ChevronsRight from "@lucide/solid/icons/chevrons-right";
import FileCode from "@lucide/solid/icons/file-code";
import FileDiff from "@lucide/solid/icons/file-diff";
import Puzzle from "@lucide/solid/icons/puzzle";
import Play from "@lucide/solid/icons/play";
import ShieldQuestionMark from "@lucide/solid/icons/shield-question-mark";
import Square from "@lucide/solid/icons/square";
import { PluginView } from "./PluginView";
import { createTimeline, DiffTimeline } from "./DiffTimeline";
import FileText from "@lucide/solid/icons/file-text";
import FileX from "@lucide/solid/icons/file-x";
import FolderIcon from "@lucide/solid/icons/folder";
import Globe from "@lucide/solid/icons/globe";
import ImageIcon from "@lucide/solid/icons/image";
import Plus from "@lucide/solid/icons/plus";
import RotateCw from "@lucide/solid/icons/rotate-cw";
import Search from "@lucide/solid/icons/search";
import Star from "@lucide/solid/icons/star";
import TableIcon from "@lucide/solid/icons/table";
import X from "@lucide/solid/icons/x";
import type { JSX } from "@solidjs/web";
import { createEffect, createSignal, For, Match, onSettled, Show, Switch } from "solid-js";
import { native } from "../../../services/native";
import { onWebMoved, webStep } from "../../../services/web";
import { shouldReduceMotion } from "../../../shared/state/settings";
import { animation } from "../../../shared/tokens/theme.css";
import { createFolderPage } from "../../../shared/components/FolderEntries";
import { isBookmarked } from "../state/bookmarks";
import { collectorOf, showPlugin, toggleCollector } from "../state/pluginCollectors";
import { closeWeb, webMoved } from "../state/webViews";
import { addressOf, type PreviewTabs, type PreviewView, webGuess } from "../state/previewTabs";
import { fileName, SourceView } from "../SourcePreview";
import { BookmarkMenu } from "./BookmarkMenu";
import { FolderView } from "./FolderView";
import { WebView } from "./WebView";
import * as css from "./PreviewSplit.css";

const SHARE_KEY = "loom.previewShare";
const MIN_SHARE = 25;
const MAX_SHARE = 75;
const DEFAULT_SHARE = 50;
/** A drag this near the even split (in %) lands on it. */
const SNAP = 3;

const clampShare = (value: number) => Math.min(MAX_SHARE, Math.max(MIN_SHARE, value));
function readShare(): number {
  try {
    const value = Number(localStorage.getItem(SHARE_KEY) ?? DEFAULT_SHARE);
    return Number.isFinite(value) ? clampShare(value) : DEFAULT_SHARE;
  } catch {
    return DEFAULT_SHARE;
  }
}
function writeShare(value: number) {
  try { localStorage.setItem(SHARE_KEY, String(value)); } catch {}
}

/** The pane's share of the width in %, one for every session tab; `shared` is the same value outside signals,
 * for a pane that comes up to start at. */
const [share, setShare] = createSignal(readShare());
let shared = share();
function applyShare(value: number, persist = false) {
  const next = clampShare(value);
  shared = next;
  setShare(() => next);
  if (persist) writeShare(next);
}

const titleOf = (view: PreviewView) =>
  view.kind === "file" ? fileName(view.source.path)
    : view.kind === "none" ? fileName(view.path)
    : view.kind === "web" ? view.title || hostOf(view.url)
    : view.kind === "blank" ? "새 탭"
    : view.kind === "diff" ? "변경 내역"
    : view.kind === "plugin" ? view.name || "플러그인"
    : view.path ? fileName(view.path.replace(/[\\/]+$/, "")) || view.path : "내 PC";

/** Why a file shows no preview, by the read's refusal code. */
const NONE_REASON: Record<string, string> = {
  binary: "이 형식은 미리 볼 수 없습니다.",
  large: "파일이 너무 커서 미리 볼 수 없습니다.",
  path: "파일을 찾거나 읽을 수 없습니다.",
  DENIED: "이 기기에는 파일을 열 권한이 없습니다.",
};

const hostOf = (url: string) => { try { return new URL(url).host || url; } catch { return url; } };

function TabIcon(props: { view: PreviewView }) {
  const kind = () => props.view.kind === "file" ? props.view.source.kind ?? "text" : props.view.kind;
  return <Switch fallback={<FileCode aria-hidden="true" />}>
    <Match when={kind() === "diff"}><FileDiff aria-hidden="true" /></Match>
    <Match when={kind() === "plugin"}><Puzzle aria-hidden="true" /></Match>
    <Match when={kind() === "folder"}><FolderIcon aria-hidden="true" /></Match>
    <Match when={kind() === "blank" || kind() === "web"}><Globe aria-hidden="true" /></Match>
    <Match when={kind() === "none"}><FileX aria-hidden="true" /></Match>
    <Match when={kind() === "image"}><ImageIcon aria-hidden="true" /></Match>
    <Match when={kind() === "model"}><Box aria-hidden="true" /></Match>
    <Match when={kind() === "spreadsheet"}><TableIcon aria-hidden="true" /></Match>
    <Match when={kind() === "pdf"}><FileText aria-hidden="true" /></Match>
  </Switch>;
}

/** The plugin's collector in place of the tab's icon: runs it, or stops it. With only data comments
 * to approve, it asks about them. */
function CollectorButton(props: { name: string }) {
  const running = () => collectorOf(props.name)?.kind === "running";
  const asks = () => {
    const state = collectorOf(props.name);
    return state?.kind === "review" && !state.runs;
  };
  const label = () => running() ? "수집기 정지" : asks() ? "주석 확인" : "수집기 실행";
  return <button type="button" class={css.collector} aria-label={`${props.name} ${label()}`} data-tip={label()}
    data-running={running() ? "" : undefined} onClick={() => toggleCollector(props.name)}>
    <Show when={running()} fallback={asks() ? <ShieldQuestionMark aria-hidden="true" /> : <Play aria-hidden="true" />}><Square aria-hidden="true" /></Show>
  </button>;
}

/** The plugin a tab shows, when it has a collector to run or comments to approve. */
const collecting = (view: PreviewView) => {
  const state = view.kind === "plugin" && view.name ? collectorOf(view.name) : undefined;
  return view.kind === "plugin" && state && state.kind !== "static" ? view.name : null;
};

/** A session tab with its preview tabs beside it on the right. In the compact layout the shown tab
 * takes the whole screen without a tab strip; the tab-count button opens the list of tabs. */
export function PreviewSplit(props: {
  compact: boolean;
  previews: PreviewTabs;
  /** Where the folder button opens a tab: the session's folder (null: home and drives). */
  home: string | null;
  /** The session tab's id: names its web tabs' native webviews apart from other sessions'. */
  session: string;
  /** The session tab is the one on screen (a native webview shows only then). */
  active: boolean;
  /** Opens a browsed folder as a new workspace. */
  onAddWorkspace?: (path: string, name: string) => void;
  children: JSX.Element;
}) {
  let root!: HTMLDivElement;
  let addressInput: HTMLInputElement | undefined;
  let chromeBox!: HTMLDivElement;
  let starButton: HTMLButtonElement | undefined;
  /** The bookmark menu, anchored under the right-aligned star button. */
  const [menu, setMenu] = createSignal<{ x: number; y: number } | null>(null);
  function openMenu(star: HTMLElement) {
    if (menu()) return setMenu(() => null);
    const box = chromeBox.getBoundingClientRect();
    const at = star.getBoundingClientRect();
    setMenu(() => ({ x: at.right - box.left, y: at.bottom - box.top + 6 }));
  }
  let reopenButton: HTMLButtonElement | undefined;
  let reopenWidth: number | undefined;
  const previews = props.previews;
  const timeline = createTimeline(() => previews.tabs().some(t => t.view.kind === "diff") ? props.home : null);
  const [resizing, setResizing] = createSignal(false);
  /** Compact: the list of tabs is up. */
  const [listing, setListing] = createSignal(false);
  let drag: { pointer: number; origin: number; width: number; start: number } | undefined;
  const open = previews.visible;
  createEffect(() => props.compact && open(), shown => {
    if (!shown) setListing(() => false);
  });
  let main!: HTMLDivElement;
  let pageDrag: ReturnType<typeof followHorizontalDrag> | undefined;

  function endDrag(e: TouchEvent) {
    pageDrag?.end(e);
    pageDrag = undefined;
  }
  function beginDrag(e: TouchEvent) {
    endDrag(e);
    if (!props.compact || !props.active || listing() || menu()) return;
    const fromPreview = open();
    if (!canPullFrom(e, fromPreview ? pane : main)) return;
    let width = 0, start = 0, progress = 0;
    pageDrag = followHorizontalDrag(e, fromPreview ? 1 : -1, {
      move(offset) {
        if (!width) {
          width = root.clientWidth || 1;
          start = (root.getBoundingClientRect().left - main.getBoundingClientRect().left) / width;
          root.dataset.sliding = "";
        }
        progress = Math.min(1, Math.max(0, start - offset / width));
        const shift = `${-100 * progress}%`;
        main.style.setProperty("--page-shift", shift);
        pane?.style.setProperty("--page-shift", shift);
      },
      release(speed) {
        delete root.dataset.sliding;
        if (settlesOpen(progress, -speed)) previews.show();
        else previews.hide();
      },
    });
  }
  // The share sits on the pane, the one box that reads it: on the split it would restyle the session beside it every move.
  let pane: HTMLElement | undefined;
  createEffect(share, value => pane?.style.setProperty(css.shareVar, value + "%"));

  function startResize(e: PointerEvent) {
    if (drag || e.button !== 0) return;
    drag = { pointer: e.pointerId, origin: e.clientX, width: Math.max(1, root.clientWidth), start: share() };
    setResizing(() => true);
    (e.currentTarget as HTMLElement).setPointerCapture(e.pointerId);
  }
  function moveResize(e: PointerEvent) {
    if (!drag || drag.pointer !== e.pointerId) return;
    const next = drag.start - (e.clientX - drag.origin) * 100 / drag.width;
    applyShare(Math.abs(next - DEFAULT_SHARE) < SNAP ? DEFAULT_SHARE : next);
  }
  function endResize(e: PointerEvent, cancel = false) {
    if (!drag || drag.pointer !== e.pointerId) return;
    if (cancel) applyShare(drag.start);
    else writeShare(share());
    drag = undefined;
    setResizing(() => false);
  }
  function resizeKeyDown(e: KeyboardEvent) {
    if (e.key === "ArrowLeft") { e.preventDefault(); applyShare(share() + 2, true); }
    else if (e.key === "ArrowRight") { e.preventDefault(); applyShare(share() - 2, true); }
  }

  // The address bar edits a draft of the shown tab's address; Enter opens it in that tab.
  const address = () => { const tab = previews.active(); return tab ? addressOf(tab.view) : ""; };
  const [draft, setDraft] = createSignal("");
  const [invalid, setInvalid] = createSignal(false);
  createEffect(address, value => {
    setDraft(() => value);
    setInvalid(() => false);
  });
  async function submit(e: SubmitEvent) {
    e.preventDefault();
    const target = draft().trim();
    if (!target) return;
    const into = previews.active()?.id;
    try {
      if (!(await previews.go(target, { into, picked: true }))) setDraft(() => address());
    } catch (problem) {
      // No such file here: a host name typed without its scheme is a web address.
      const web = String(problem) === "path" ? webGuess(target) : null;
      if (web) await previews.go(web, { into }).catch(() => setInvalid(() => true));
      else setInvalid(() => true);
    }
  }

  const fileView = () => { const view = previews.active()?.view; return view?.kind === "file" ? view : null; };
  const plugin = () => { const view = previews.active()?.view; return view?.kind === "plugin" ? view : null; };
  const folderTab = () => { const tab = previews.active(); return tab?.view.kind === "folder" ? tab.id : null; };
  // Web tabs: a native webview each on the desktop, named by session and tab.
  const webId = (id: number) => `${props.session.replace(/[^A-Za-z0-9_-]/g, "_")}-${id}`;
  const webTab = () => { const tab = previews.active(); return tab?.view.kind === "web" ? tab.id : null; };
  const webView = () => { const view = previews.active()?.view; return view?.kind === "web" ? view : null; };
  let webIds = new Set<string>();
  createEffect(previews.tabs, list => {
    const now = new Set(list.filter(t => t.view.kind === "web").map(t => webId(t.id)));
    for (const id of webIds) if (!now.has(id)) closeWeb(id);
    webIds = now;
  });
  // Plugins shown in any tab, in front or not, run until the last of their tabs is gone.
  const plugins = new Map<string, () => void>();
  createEffect(() => JSON.stringify([...new Set(previews.tabs().flatMap(t => t.view.kind === "plugin" && t.view.name ? [t.view.name] : []))]), names => {
    const now = new Set(JSON.parse(names) as string[]);
    for (const [name, release] of plugins) if (!now.has(name)) { plugins.delete(name); release(); }
    for (const name of now) if (!plugins.has(name)) plugins.set(name, showPlugin(name));
  });
  onSettled(() => () => { for (const release of plugins.values()) release(); plugins.clear(); });
  onSettled(() => {
    if (!native) return;
    const stop = onWebMoved(moved => {
      const tab = previews.tabs().find(t => webId(t.id) === moved.id);
      if (!tab) return;
      if (moved.url) webMoved(moved.id, moved.url);
      previews.webMoved(tab.id, moved.url, moved.title);
    });
    return () => {
      void stop.then(unlisten => unlisten());
      for (const id of webIds) closeWeb(id);
    };
  });
  function step(direction: "back" | "forward") {
    const tab = previews.active();
    if (!tab) return;
    if (tab.view.kind === "web") void webStep(webId(tab.id), direction).catch(() => {});
    else if (direction === "back") previews.back(tab.id);
    else previews.forward(tab.id);
  }
  /** A web tab's page keeps its own history (desktop only); others step through the tab's. */
  const canStep = (direction: "back" | "forward") => {
    const tab = previews.active();
    if (tab?.view.kind === "web") return native;
    return !!(direction === "back" ? tab?.back.length : tab?.forward.length);
  };

  // The shown folder tab's listing.
  const folder = createFolderPage(true);
  const folderPath = () => { const view = previews.active()?.view; return view?.kind === "folder" ? view.path : undefined; };
  createEffect(folderPath, path => { if (path !== undefined) void folder.browse(path); });
  const goFolder = (path: string | null) => { const id = folderTab(); if (id !== null) previews.navigate(id, { kind: "folder", path }); };

  function reload() {
    const tab = previews.active();
    if (tab?.view.kind === "web") { if (native) void webStep(webId(tab.id), "reload").catch(() => {}); }
    else if (tab?.view.kind === "file" || tab?.view.kind === "none") previews.go(addressOf(tab.view), { into: tab.id, replace: true, picked: true }).catch(() => setInvalid(() => true));
    else if (tab?.view.kind === "folder") void folder.browse(tab.view.path);
    else if (tab?.view.kind === "diff") timeline.refresh();
    else if (tab?.view.kind === "plugin") void previews.go(addressOf(tab.view), { into: tab.id, picked: true, replace: true });
  }
  function openBlank() {
    previews.open({ kind: "blank" });
    setListing(() => false);
    requestAnimationFrame(() => addressInput?.focus());
  }
  // Desktop: animate the folded pill expanding/shrinking leftward from a circle as it opens or its tab count changes.
  createEffect(() => [!props.compact && !open(), previews.tabs().length] as const, ([folded]) => {
    if (!folded) { reopenWidth = undefined; return; }
    requestAnimationFrame(() => {
      const el = reopenButton;
      if (!el?.isConnected) return;
      const to = el.offsetWidth;
      const from = reopenWidth ?? el.offsetHeight;
      reopenWidth = to;
      if (from !== to && !shouldReduceMotion()) {
        el.animate([{ width: `${from}px` }, { width: `${to}px` }], { ...animation.expand });
      }
    });
  });

  function tabZone(el: HTMLElement, axis: "x" | "y") {
    dropZone(el, "previewTabs", {
      axis,
      accept: (_, sameList) => sameList,
      onDrop: (item, at) => previews.move(Number(item.id), at),
    });
  }
  function dragTab(e: PointerEvent, id: number) {
    if (e.isPrimary && previews.tabs().length > 1) dragSource(e, { kind: "previewTab", id: String(id) });
  }

  function pick(id: number) {
    previews.select(id);
    previews.show();
    setListing(() => false);
  }

  return <div ref={root} class={css.split} data-resizing={resizing() ? "yes" : undefined}
    data-preview={props.compact && open() ? "" : undefined}
    onTouchStart={beginDrag} onTouchMove={e => pageDrag?.move(e)}
    onTouchEnd={endDrag} onTouchCancel={endDrag}>
    <div ref={main} class={css.main} inert={props.compact && open()}>
      {props.children}
      <Show when={props.compact}>
        <button type="button" class={`${css.count} ${css.badge}`} aria-label={`미리보기 펼치기, 열린 탭 ${previews.tabs().length}개`} onClick={previews.show}>
          <span>{previews.tabs().length}</span>
        </button>
      </Show>
    </div>
    <Show when={!props.compact && !open()}>
      <button ref={el => { reopenButton = el; }} type="button" class={css.reopen}
        data-count={previews.tabs().length ? "yes" : undefined}
        aria-label={`미리보기 펼치기, 열린 탭 ${previews.tabs().length}개`}
        data-tip="미리보기 펼치기" onClick={previews.show}>
        <ChevronLeft aria-hidden="true" />
        <Show when={previews.tabs().length}>{count => <span>{count()}</span>}</Show>
      </button>
    </Show>
    <Show when={props.compact || open()}>
      <Show when={!props.compact}>
        <button type="button" class={css.resizeHandle} role="separator" aria-orientation="vertical"
          aria-label="미리보기 너비 조정" aria-valuemin={MIN_SHARE} aria-valuemax={MAX_SHARE}
          aria-valuenow={Math.round(share())} data-resizing={resizing() ? "yes" : undefined}
          onPointerDown={startResize} onPointerMove={moveResize} onPointerUp={e => endResize(e)}
          onPointerCancel={e => endResize(e, true)} onLostPointerCapture={e => endResize(e, true)}
          onDblClick={() => applyShare(DEFAULT_SHARE, true)} onKeyDown={resizeKeyDown} />
      </Show>
      <aside ref={el => { pane = el; el.style.setProperty(css.shareVar, shared + "%"); }} class={css.pane} data-gesture="" inert={!open()} aria-label="미리보기">
        {/* Desktop: the address bar over the tabs, rounded into one card. */}
        <div ref={chromeBox} class={css.chrome}>
          <div class={css.toolbar}>
            <button type="button" class={`${css.tool} ${css.strong}`} aria-label="폴더 열기" data-tip="폴더 열기"
              onClick={() => previews.open({ kind: "folder", path: props.home })}>
              <FolderIcon aria-hidden="true" />
            </button>
            <form class={css.addressBar} data-invalid={invalid() ? "yes" : undefined} onSubmit={e => void submit(e)}>
              <Search class={css.addressIcon} aria-hidden="true" />
              <input ref={el => { addressInput = el; }} class={css.address} type="text" spellcheck={false} autocomplete="off"
                aria-label="주소" placeholder="파일 경로, 웹 주소, diff, plugin/" aria-invalid={invalid() ? "true" : undefined}
                value={draft()} onInput={e => { setDraft(() => e.currentTarget.value); setInvalid(() => false); }}
                onFocus={e => e.currentTarget.select()}
                onKeyDown={e => { if (e.key === "Escape") { setDraft(() => address()); e.currentTarget.blur(); } }} />
              <div class={css.addressTools}>
                <button type="button" class={css.addressTool} data-history aria-label="뒤로" data-tip="뒤로"
                  disabled={!canStep("back")} onClick={() => step("back")}>
                  <ArrowLeft aria-hidden="true" />
                </button>
                <button type="button" class={css.addressTool} data-history aria-label="앞으로" data-tip="앞으로"
                  disabled={!canStep("forward")} onClick={() => step("forward")}>
                  <ArrowRight aria-hidden="true" />
                </button>
                <span class={css.addressDivider} data-history aria-hidden="true" />
                <button type="button" class={css.addressTool} aria-label="새로 고침" data-tip="새로 고침"
                  disabled={!previews.active() || previews.active()?.view.kind === "blank"} onClick={reload}>
                  <RotateCw aria-hidden="true" />
                </button>
              </div>
            </form>
            <Show when={!props.compact}>
              <button type="button" class={css.fold} aria-label="미리보기 접기" data-tip="미리보기 접기"
                onClick={() => { setMenu(() => null); previews.hide(); }}>
                <ChevronsRight aria-hidden="true" />
              </button>
            </Show>
            {/* Compact: the tab count opens the list of tabs; the back button takes the spot the count had on the session. */}
            <Show when={props.compact}>
              <Show when={previews.tabs().length} fallback={
                <button type="button" class={css.tool} aria-label="새 탭" onClick={openBlank}><Plus aria-hidden="true" /></button>
              }>{count =>
                <button type="button" class={css.count}
                  aria-label={`열린 탭 ${count()}개 보기`} onClick={() => setListing(() => true)}>
                  <span>{count()}</span>
                </button>}
              </Show>
              <button type="button" class={`${css.back} ${css.strong}`} aria-label="돌아가기" onClick={previews.hide}>
                <ArrowLeft aria-hidden="true" />
              </button>
            </Show>
          </div>
          <Show when={!props.compact}>
            <div class={css.tabStrip}>
              <div ref={el => tabZone(el, "x")} class={css.tabs} role="tablist" aria-label="열린 탭">
                <For each={previews.tabs()}>{tab =>
                  <div class={css.tab} data-drag-id={tab.id} data-active={tab.id === previews.active()?.id ? "yes" : undefined}>
                    <Show when={collecting(tab.view)}>{name => <CollectorButton name={name()} />}</Show>
                    <button type="button" class={css.tabLabel} onPointerDown={e => dragTab(e, tab.id)} role="tab" data-tip={addressOf(tab.view) || titleOf(tab.view)}
                      aria-selected={tab.id === previews.active()?.id ? "true" : "false"}
                      onClick={() => previews.select(tab.id)}
                      onAuxClick={e => { if (e.button === 1) previews.close(tab.id); }}>
                      <Show when={!collecting(tab.view)}><TabIcon view={tab.view} /></Show>
                      <span>{titleOf(tab.view)}</span>
                    </button>
                    <button type="button" class={css.tabClose} aria-label={titleOf(tab.view) + " 닫기"}
                      onClick={() => previews.close(tab.id)}>
                      <X aria-hidden="true" />
                    </button>
                  </div>}
                </For>
                <button type="button" class={css.newTab} aria-label="새 탭" data-tip="새 탭" onClick={openBlank}>
                  <Plus aria-hidden="true" />
                </button>
              </div>
              <button ref={el => { starButton = el; }} type="button" class={css.bookmarkBtn}
                aria-label="북마크" data-tip="북마크"
                data-on={isBookmarked(address()) ? "yes" : undefined}
                onClick={e => openMenu(e.currentTarget)}>
                <Star aria-hidden="true" />
              </button>
            </div>
          </Show>
          <Show when={menu()} keyed>{at =>
            <BookmarkMenu address={address()} title={titleOf(previews.active()?.view ?? { kind: "blank" })} at={at} anchor={starButton}
              onOpen={address => void previews.go(address, { into: previews.active()?.id, picked: true }).catch(() => setInvalid(() => true))}
              close={() => setMenu(() => null)} />}
          </Show>
        </div>
        <Show when={plugin()} keyed>{view =>
          <PluginView name={view.name} active={props.active && open()}
            onOpen={name => void previews.go("plugin/" + name, { into: previews.active()?.id, picked: true })} />}
        </Show>
        <Show when={previews.active()?.view.kind === "diff"}>
          <DiffTimeline timeline={timeline} />
        </Show>
        <Show when={fileView()} keyed>{view => <SourceView source={view.source} />}</Show>
        <Show when={folderTab() !== null}>
          <FolderView folder={folder} path={folderPath() ?? null} onNavigate={goFolder}
            onOpenFile={path => void previews.openPicked(path).catch(() => {})}
            onAddWorkspace={props.onAddWorkspace} />
        </Show>
        <Show when={webTab()} keyed>{id =>
          <WebView id={webId(id)} url={webView()?.url ?? ""} title={titleOf(webView() ?? { kind: "blank" })}
            shown={props.active && open() && !menu()} />}
        </Show>
        <Show when={!previews.active() || previews.active()?.view.kind === "blank"}>
          <p class={css.blank}>파일 경로나 웹 주소를 입력하세요.<span>실시간 변경 내역은 diff, 플러그인 목록은 plugin/</span></p>
        </Show>
        <Show when={(() => { const view = previews.active()?.view; return view?.kind === "none" ? view : null; })()}>{view =>
          <div class={css.blank}>
            <FileX class={css.noneIcon} aria-hidden="true" />
            <strong>미리보기 없음</strong>
            <span>{NONE_REASON[view().reason] ?? "파일을 읽을 수 없습니다."}</span>
          </div>}
        </Show>
      </aside>
    </Show>
    {/* After the pane: both sit at the drawer's layer, so the later one is on top. */}
    <Show when={props.compact && open() && listing()}>
      <section class={css.switcher} data-gesture="" aria-label="열린 탭">
        <header class={css.switcherBar}>
          <strong>탭 {previews.tabs().length}개</strong>
          <button type="button" class={css.tool} aria-label="새 탭" onClick={openBlank}><Plus aria-hidden="true" /></button>
          <button type="button" class={`${css.back} ${css.strong}`} aria-label="돌아가기" onClick={() => setListing(() => false)}>
            <ArrowLeft aria-hidden="true" />
          </button>
        </header>
        <ul ref={el => tabZone(el, "y")} class={css.cards}>
          <For each={previews.tabs()}>{tab =>
            <li class={css.card} data-drag-id={tab.id} data-active={tab.id === previews.active()?.id ? "yes" : undefined}>
              <Show when={collecting(tab.view)}>{name => <CollectorButton name={name()} />}</Show>
              <button type="button" class={css.cardOpen} onPointerDown={e => dragTab(e, tab.id)} onClick={() => pick(tab.id)}>
                <Show when={!collecting(tab.view)}><TabIcon view={tab.view} /></Show>
                <span class={css.cardText}>
                  <strong>{titleOf(tab.view)}</strong>
                  <small>{addressOf(tab.view) || (tab.view.kind === "folder" ? "내 PC" : "주소 없음")}</small>
                </span>
              </button>
              <button type="button" class={css.tool} aria-label={titleOf(tab.view) + " 닫기"} onClick={() => previews.close(tab.id)}>
                <X aria-hidden="true" />
              </button>
            </li>}
          </For>
        </ul>
      </section>
    </Show>
  </div>;
}
