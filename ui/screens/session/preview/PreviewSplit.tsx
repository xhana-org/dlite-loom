import ArrowLeft from "@lucide/solid/icons/arrow-left";
import ArrowRight from "@lucide/solid/icons/arrow-right";
import ArrowUp from "@lucide/solid/icons/arrow-up";
import Box from "@lucide/solid/icons/box";
import Check from "@lucide/solid/icons/check";
import Copy from "@lucide/solid/icons/copy";
import FileCode from "@lucide/solid/icons/file-code";
import FileText from "@lucide/solid/icons/file-text";
import FileX from "@lucide/solid/icons/file-x";
import FolderIcon from "@lucide/solid/icons/folder";
import Globe from "@lucide/solid/icons/globe";
import ImageIcon from "@lucide/solid/icons/image";
import Plus from "@lucide/solid/icons/plus";
import RotateCw from "@lucide/solid/icons/rotate-cw";
import Search from "@lucide/solid/icons/search";
import TableIcon from "@lucide/solid/icons/table";
import X from "@lucide/solid/icons/x";
import type { JSX } from "@solidjs/web";
import { createEffect, createSignal, For, Match, Show, Switch } from "solid-js";
import { shouldReduceMotion } from "../../../shared/state/settings";
import { animation } from "../../../shared/tokens/theme.css";
import { createFolderPage } from "../../../shared/components/FolderEntries";
import { addressOf, type PreviewTabs, type PreviewView } from "../state/previewTabs";
import { fileName, SourceView } from "../SourcePreview";
import { FolderView } from "./FolderView";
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

/** The pane's share of the width in %, one for every session tab. */
const [share, setShare] = createSignal(readShare());
function applyShare(value: number, persist = false) {
  const next = clampShare(value);
  setShare(() => next);
  if (persist) writeShare(next);
}

const titleOf = (view: PreviewView) =>
  view.kind === "file" ? fileName(view.source.path)
    : view.kind === "none" ? fileName(view.path)
    : view.kind === "blank" ? "새 탭"
    : view.path ? fileName(view.path.replace(/[\\/]+$/, "")) || view.path : "내 PC";

/** The folder holding `path`; a drive root keeps its separator. */
function dirOf(path: string): string | null {
  const at = Math.max(path.lastIndexOf("/"), path.lastIndexOf("\\"));
  if (at < 0) return null;
  const dir = path.slice(0, at);
  return /^[A-Za-z]:$/.test(dir) ? dir + "\\" : dir || "/";
}

function TabIcon(props: { view: PreviewView }) {
  const kind = () => props.view.kind === "file" ? props.view.source.kind ?? "text" : props.view.kind;
  return <Switch fallback={<FileCode aria-hidden="true" />}>
    <Match when={kind() === "folder"}><FolderIcon aria-hidden="true" /></Match>
    <Match when={kind() === "blank"}><Globe aria-hidden="true" /></Match>
    <Match when={kind() === "none"}><FileX aria-hidden="true" /></Match>
    <Match when={kind() === "image"}><ImageIcon aria-hidden="true" /></Match>
    <Match when={kind() === "model"}><Box aria-hidden="true" /></Match>
    <Match when={kind() === "spreadsheet"}><TableIcon aria-hidden="true" /></Match>
    <Match when={kind() === "pdf"}><FileText aria-hidden="true" /></Match>
  </Switch>;
}

/** A session tab with its preview tabs beside it on the right. In the compact layout the shown tab
 * takes the whole screen without a tab strip; the tab-count button opens the list of tabs. */
export function PreviewSplit(props: {
  compact: boolean;
  previews: PreviewTabs;
  /** Where the folder button opens a tab: the session's folder (null: home and drives). */
  home: string | null;
  children: JSX.Element;
}) {
  let root!: HTMLDivElement;
  let addressInput: HTMLInputElement | undefined;
  let countButton: HTMLButtonElement | undefined;
  let backButton: HTMLButtonElement | undefined;
  const previews = props.previews;
  const [resizing, setResizing] = createSignal(false);
  /** Compact: the list of tabs is up. */
  const [listing, setListing] = createSignal(false);
  let drag: { pointer: number; origin: number; width: number; start: number } | undefined;
  const open = () => previews.tabs().length > 0 && (!props.compact || previews.visible());
  createEffect(share, value => root.style.setProperty(css.shareVar, value + "%"));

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
  const [copied, setCopied] = createSignal(false);
  createEffect(address, value => {
    setDraft(() => value);
    setInvalid(() => false);
  });
  async function submit(e: SubmitEvent) {
    e.preventDefault();
    const target = draft().trim();
    if (!target) return;
    try {
      if (!(await previews.go(target, previews.active()?.id))) setDraft(() => address());
    } catch {
      setInvalid(() => true);
    }
  }
  async function copyAddress() {
    try {
      await navigator.clipboard.writeText(address());
      setCopied(() => true);
      setTimeout(() => setCopied(() => false), 1200);
    } catch {}
  }

  const fileView = () => { const view = previews.active()?.view; return view?.kind === "file" ? view : null; };
  const folderTab = () => { const tab = previews.active(); return tab?.view.kind === "folder" ? tab.id : null; };
  // The shown folder tab's listing.
  const folder = createFolderPage(true);
  createEffect(() => { const view = previews.active()?.view; return view?.kind === "folder" ? view.path : undefined; },
    path => { if (path !== undefined) void folder.browse(path); });
  const goFolder = (path: string | null) => { const id = folderTab(); if (id !== null) previews.navigate(id, { kind: "folder", path }); };

  /** Where ↑ goes: the shown file's folder, or the shown folder's parent; undefined when there is none. */
  const upward = (): string | null | undefined => {
    const view = previews.active()?.view;
    if (view?.kind === "file") return dirOf(view.source.path);
    if (view?.kind === "none") return dirOf(view.path);
    if (view?.kind === "folder" && view.path !== null) return folder.page()?.parent ?? null;
    return undefined;
  };
  function goUp() {
    const tab = previews.active();
    const to = upward();
    if (tab && to !== undefined) previews.navigate(tab.id, { kind: "folder", path: to });
  }
  function reload() {
    const tab = previews.active();
    if (tab?.view.kind === "file" || tab?.view.kind === "none") previews.go(addressOf(tab.view), tab.id, true).catch(() => setInvalid(() => true));
    else if (tab?.view.kind === "folder") void folder.browse(tab.view.path);
  }
  function openBlank() {
    previews.open({ kind: "blank" });
    setListing(() => false);
    requestAnimationFrame(() => addressInput?.focus());
  }
  // Compact: the pane comes up with the tab count gliding from where it sat on the session (now the
  // back button's spot) one place left, and the back button sliding in from the edge behind it.
  createEffect(() => props.compact && open(), shown => {
    if (shown && !shouldReduceMotion()) requestAnimationFrame(slideIn);
  });
  function slideIn() {
    if (!countButton?.isConnected || !backButton?.isConnected) return;
    const shift = backButton.getBoundingClientRect().left - countButton.getBoundingClientRect().left;
    countButton.animate([{ transform: `translateX(${shift}px)` }, { transform: "none" }], { ...animation.enter });
    backButton.animate([{ transform: "translateX(120%)", opacity: 0 }, { transform: "none", opacity: 1 }], { ...animation.enter });
  }

  function pick(id: number) {
    previews.select(id);
    previews.show();
    setListing(() => false);
  }

  return <div ref={root} class={css.split} data-resizing={resizing() ? "yes" : undefined}>
    <div class={css.main}>{props.children}</div>
    {/* The compact layout's way back to its tabs: their count, as a browser shows it, level with the drawer button. */}
    <Show when={props.compact && !previews.visible() && previews.tabs().length}>{count =>
      <button type="button" class={`${css.count} ${css.badge}`} aria-label={`열린 탭 ${count()}개`} onClick={previews.show}>
        <span>{count()}</span>
      </button>}
    </Show>
    <Show when={open()}>
      <Show when={!props.compact}>
        <button type="button" class={css.resizeHandle} role="separator" aria-orientation="vertical"
          aria-label="미리보기 너비 조정" aria-valuemin={MIN_SHARE} aria-valuemax={MAX_SHARE}
          aria-valuenow={Math.round(share())} data-resizing={resizing() ? "yes" : undefined}
          onPointerDown={startResize} onPointerMove={moveResize} onPointerUp={e => endResize(e)}
          onPointerCancel={e => endResize(e, true)} onLostPointerCapture={e => endResize(e, true)}
          onDblClick={() => applyShare(DEFAULT_SHARE, true)} onKeyDown={resizeKeyDown} />
      </Show>
      <aside class={css.pane} aria-label="미리보기">
        {/* Desktop: the address bar over the tabs, rounded into one card. */}
        <div class={css.chrome}>
          <div class={css.toolbar}>
            <button type="button" class={`${css.tool} ${css.strong}`} aria-label="폴더 열기" data-tip="폴더 열기"
              onClick={() => previews.open({ kind: "folder", path: props.home })}>
              <FolderIcon aria-hidden="true" />
            </button>
            <form class={css.addressBar} data-invalid={invalid() ? "yes" : undefined} onSubmit={e => void submit(e)}>
              <Search class={css.addressIcon} aria-hidden="true" />
              <input ref={el => { addressInput = el; }} class={css.address} type="text" spellcheck={false} autocomplete="off"
                aria-label="주소" placeholder="파일 경로 또는 웹 주소를 입력하세요" aria-invalid={invalid() ? "true" : undefined}
                value={draft()} onInput={e => { setDraft(() => e.currentTarget.value); setInvalid(() => false); }}
                onFocus={e => e.currentTarget.select()}
                onKeyDown={e => { if (e.key === "Escape") { setDraft(() => address()); e.currentTarget.blur(); } }} />
              <div class={css.addressTools}>
                <button type="button" class={css.addressTool} aria-label="주소 복사" data-tip={copied() ? "복사됨" : "주소 복사"}
                  disabled={!address()} onClick={() => void copyAddress()}>
                  <Show when={copied()} fallback={<Copy aria-hidden="true" />}><Check aria-hidden="true" /></Show>
                </button>
                <span class={css.addressDivider} aria-hidden="true" />
                <button type="button" class={css.addressTool} data-history aria-label="뒤로" data-tip="뒤로"
                  disabled={!previews.active()?.back.length} onClick={() => { const tab = previews.active(); if (tab) previews.back(tab.id); }}>
                  <ArrowLeft aria-hidden="true" />
                </button>
                <button type="button" class={css.addressTool} data-history aria-label="앞으로" data-tip="앞으로"
                  disabled={!previews.active()?.forward.length} onClick={() => { const tab = previews.active(); if (tab) previews.forward(tab.id); }}>
                  <ArrowRight aria-hidden="true" />
                </button>
                <button type="button" class={css.addressTool} aria-label="상위 폴더" data-tip="상위 폴더"
                  disabled={upward() === undefined || folder.busy()} onClick={goUp}>
                  <ArrowUp aria-hidden="true" />
                </button>
                <span class={css.addressDivider} aria-hidden="true" />
                <button type="button" class={css.addressTool} aria-label="새로 고침" data-tip="새로 고침"
                  disabled={previews.active()?.view.kind === "blank"} onClick={reload}>
                  <RotateCw aria-hidden="true" />
                </button>
              </div>
            </form>
            {/* Compact: the tab count opens the list of tabs; the back button takes the spot the count had on the session. */}
            <Show when={props.compact}>
              <button ref={el => { countButton = el; }} type="button" class={css.count}
                aria-label={`열린 탭 ${previews.tabs().length}개 보기`} onClick={() => setListing(() => true)}>
                <span>{previews.tabs().length}</span>
              </button>
              <button ref={el => { backButton = el; }} type="button" class={`${css.back} ${css.strong}`} aria-label="돌아가기" onClick={previews.hide}>
                <ArrowLeft aria-hidden="true" />
              </button>
            </Show>
          </div>
          <Show when={!props.compact}>
            <div class={css.tabStrip}>
              <div class={css.tabs} role="tablist" aria-label="열린 탭">
                <For each={previews.tabs()}>{tab =>
                  <div class={css.tab} data-active={tab.id === previews.active()?.id ? "yes" : undefined}>
                    <button type="button" class={css.tabLabel} role="tab" data-tip={addressOf(tab.view) || titleOf(tab.view)}
                      aria-selected={tab.id === previews.active()?.id ? "true" : "false"}
                      onClick={() => previews.select(tab.id)}
                      onAuxClick={e => { if (e.button === 1) previews.close(tab.id); }}>
                      <TabIcon view={tab.view} />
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
            </div>
          </Show>
        </div>
        <Show when={fileView()} keyed>{view => <SourceView source={view.source} />}</Show>
        <Show when={folderTab() !== null}>
          <FolderView folder={folder} onNavigate={goFolder}
            onOpenFile={path => void previews.openPicked(path).catch(() => {})} />
        </Show>
        <Show when={previews.active()?.view.kind === "blank"}>
          <p class={css.blank}>주소창에 파일 경로나 웹 주소를 입력하세요</p>
        </Show>
        <Show when={(() => { const view = previews.active()?.view; return view?.kind === "none" ? view : null; })()}>{view =>
          <div class={css.blank}>
            <FileX class={css.noneIcon} aria-hidden="true" />
            <strong>미리보기 없음</strong>
            <span>{view().reason === "large" ? "파일이 너무 커서 미리 볼 수 없습니다." : "이 형식은 미리 볼 수 없습니다."}</span>
          </div>}
        </Show>
      </aside>
    </Show>
    {/* After the pane: both sit at the drawer's layer, so the later one is on top. */}
    <Show when={props.compact && listing() && previews.tabs().length}>{count =>
      <section class={css.switcher} aria-label="열린 탭">
        <header class={css.switcherBar}>
          <strong>탭 {count()}개</strong>
          <button type="button" class={css.tool} aria-label="새 탭" onClick={openBlank}><Plus aria-hidden="true" /></button>
          <button type="button" class={`${css.back} ${css.strong}`} aria-label="돌아가기" onClick={() => setListing(() => false)}>
            <ArrowLeft aria-hidden="true" />
          </button>
        </header>
        <ul class={css.cards}>
          <For each={previews.tabs()}>{tab =>
            <li class={css.card} data-active={tab.id === previews.active()?.id ? "yes" : undefined}>
              <button type="button" class={css.cardOpen} onClick={() => pick(tab.id)}>
                <TabIcon view={tab.view} />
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
      </section>}
    </Show>
  </div>;
}
