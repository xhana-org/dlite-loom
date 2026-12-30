import ChevronRight from "@lucide/solid/icons/chevron-right";
import FileText from "@lucide/solid/icons/file-text";
import FolderIcon from "@lucide/solid/icons/folder";
import type { JSX } from "@solidjs/web";
import { createEffect, createMemo, createSignal, For, onSettled, Show } from "solid-js";
import { currentStatus } from "../../services/host";
import { hostFolders, type FolderPage } from "../../services/workspaces";
import * as css from "./FolderEntries.css";

/** Rows a host folder read returns at most; the next ones are another page. */
export const FOLDER_PAGE = 100;

/** One host folder's listing, read a page at a time. `path` null is the home and drives list.
 * With `wanted`, the folder it names is read each time it changes (a new object asks again). */
export function createFolderPage(includeFiles: boolean, wanted?: () => { path: string | null }) {
  const [page, setPage] = createSignal<FolderPage>();
  const [running, setRunning] = createSignal(false);
  const [failure, setFailure] = createSignal("");
  const [offset, setOffset] = createSignal(0);
  let seq = 0;
  // The last `wanted` asked for, and the last one a read came back for: until they meet it is busy, from the very
  // flush `wanted` changes in (UI 4-7).
  let asked: { path: string | null } | undefined;
  const [answered, setAnswered] = createSignal<{ path: string | null }>();
  const busy = createMemo(() => running() || answered() !== wanted?.(), { name: "createFolderPage.busy" });
  const error = () => busy() ? "" : failure();

  function browse(path: string | null, start = 0) {
    setRunning(() => true);
    return read(path, start);
  }
  async function read(path: string | null, start: number) {
    const mine = ++seq;
    let failed = "";
    try {
      const result = await hostFolders(path, start, includeFiles);
      if (mine !== seq) return;
      setPage(() => result);
      setOffset(() => start);
    } catch (e) {
      if (mine !== seq) return;
      if (e === "OFFLINE" || currentStatus().link !== "open") return;
      failed = e === "DENIED" ? "완전 권한이 필요합니다." : "이 위치를 읽을 수 없습니다.";
    } finally {
      if (mine === seq) {
        setFailure(() => failed);
        setAnswered(() => asked);
        setRunning(() => false);
      }
    }
  }
  if (wanted) createEffect(wanted, next => { asked = next; void read(next.path, 0); });

  const path = () => page()?.current?.[0] ?? null;
  return {
    page, busy, error, offset, browse, path,
    previous: () => void browse(path(), Math.max(0, offset() - FOLDER_PAGE)),
    next: () => void browse(path(), offset() + FOLDER_PAGE),
  };
}

export type FolderPageState = ReturnType<typeof createFolderPage>;

export function RenameInput(props: {
  initial: string;
  isDir: boolean;
  onCommit: (next: string) => void;
  onCancel: () => void;
}) {
  let input!: HTMLInputElement;
  let done = false;
  const finish = (commit: boolean) => {
    if (done) return;
    done = true;
    const value = input.value.trim();
    if (commit && value && value !== props.initial) props.onCommit(value);
    else props.onCancel();
  };
  onSettled(() => {
    input.focus();
    const dot = !props.isDir ? props.initial.lastIndexOf(".") : -1;
    input.setSelectionRange(0, dot > 0 ? dot : props.initial.length);
  });
  return <input ref={input} class={css.renameInput} type="text" value={props.initial}
    spellcheck={false} autocomplete="off" aria-label="새 이름"
    onClick={e => e.stopPropagation()}
    onContextMenu={e => e.stopPropagation()}
    onBlur={() => finish(true)}
    onKeyDown={e => {
      if (e.key === "Enter") { e.preventDefault(); finish(true); }
      else if (e.key === "Escape") { e.preventDefault(); finish(false); }
    }} />;
}

/** The listing: folders, then files when they are included. A file is a button only with `onFile`.
 * `children` scroll with it, after the rows. Uses an overlay scrollbar that takes no layout width. */
export function FolderEntries(props: {
  folder: FolderPageState;
  includeFiles: boolean;
  onFolder: (path: string) => void;
  onFile?: (path: string) => void;
  onFolderContext?: (e: MouseEvent, path: string, name: string) => void;
  onFileContext?: (e: MouseEvent, path: string, name: string) => void;
  onEmptyContext?: (e: MouseEvent) => void;
  renamingPath?: string | null;
  onRenameCommit?: (path: string, nextName: string) => void;
  onRenameCancel?: () => void;
  cutPath?: string | null;
  children?: JSX.Element;
}) {
  let list!: HTMLDivElement;
  let thumb!: HTMLDivElement;
  const [hasScroll, setHasScroll] = createSignal(false);
  const [scrolling, setScrolling] = createSignal(false);
  let hideTimer: number | undefined;
  let drag: { pointer: number; startY: number; startScroll: number; ratio: number } | undefined;

  const dirs = () => props.folder.page()?.entries ?? [];
  const files = () => props.includeFiles ? (props.folder.page()?.files ?? []) : [];
  const isEmpty = () => !props.folder.busy() && dirs().length === 0 && files().length === 0;

  function syncThumb() {
    if (!list || !thumb) return;
    const { scrollTop, scrollHeight, clientHeight } = list;
    const maxScroll = scrollHeight - clientHeight;
    if (maxScroll <= 1) {
      setHasScroll(() => false);
      return;
    }
    setHasScroll(() => true);
    const pad = 4;
    const track = Math.max(1, clientHeight - pad * 2);
    const height = Math.max(24, (clientHeight / scrollHeight) * track);
    const top = pad + (scrollTop / maxScroll) * Math.max(0, track - height);
    thumb.style.setProperty("--thumb-h", `${height}px`);
    thumb.style.setProperty("--thumb-y", `${top}px`);
  }

  function handleScroll() {
    syncThumb();
    setScrolling(() => true);
    clearTimeout(hideTimer);
    hideTimer = window.setTimeout(() => setScrolling(() => false), 700);
  }

  function startDrag(e: PointerEvent) {
    if (e.button !== 0 || !list) return;
    e.preventDefault();
    e.stopPropagation();
    const { scrollTop, scrollHeight, clientHeight } = list;
    const maxScroll = scrollHeight - clientHeight;
    if (maxScroll <= 0) return;
    const track = Math.max(1, clientHeight - 8);
    const height = Math.max(24, (clientHeight / scrollHeight) * track);
    const travel = Math.max(1, track - height);
    drag = { pointer: e.pointerId, startY: e.clientY, startScroll: scrollTop, ratio: maxScroll / travel };
    setScrolling(() => true);
    (e.currentTarget as HTMLElement).setPointerCapture(e.pointerId);
  }

  function moveDrag(e: PointerEvent) {
    if (!drag || drag.pointer !== e.pointerId || !list) return;
    list.scrollTop = drag.startScroll + (e.clientY - drag.startY) * drag.ratio;
  }

  function endDrag(e: PointerEvent) {
    if (!drag || drag.pointer !== e.pointerId) return;
    drag = undefined;
    clearTimeout(hideTimer);
    hideTimer = window.setTimeout(() => setScrolling(() => false), 700);
  }

  createEffect(props.folder.page, () => {
    if (list) list.scrollTop = 0;
    requestAnimationFrame(syncThumb);
  });

  onSettled(() => {
    const ro = new ResizeObserver(syncThumb);
    ro.observe(list);
    syncThumb();
    return () => {
      ro.disconnect();
      clearTimeout(hideTimer);
    };
  });

  return <div class={css.body} aria-busy={props.folder.busy() ? "true" : "false"}
    onContextMenu={e => { if (props.onEmptyContext) props.onEmptyContext(e); }}>
    <div class={css.cardWrap}>
      <div class={css.card} ref={list} onScroll={handleScroll}>
        <For each={dirs()} keyed={entry => entry[0]}>{entry =>
          <Show when={props.renamingPath === entry()[0]} fallback={
            <button type="button" class={css.item} disabled={props.folder.busy()}
              data-cut={props.cutPath === entry()[0] ? "yes" : undefined}
              onClick={() => props.onFolder(entry()[0])}
              onContextMenu={e => {
                if (!props.onFolderContext) return;
                e.stopPropagation();
                props.onFolderContext(e, entry()[0], entry()[1]);
              }}>
              <FolderIcon class={css.folderIcon} aria-hidden="true" />
              <span class={css.itemLabel}>{entry()[1]}</span>
              <ChevronRight class={css.chevron} aria-hidden="true" />
            </button>
          }>
            <div class={css.renameRow}>
              <FolderIcon class={css.folderIcon} aria-hidden="true" />
              <RenameInput initial={entry()[1]} isDir
                onCommit={next => props.onRenameCommit?.(entry()[0], next)}
                onCancel={() => props.onRenameCancel?.()} />
            </div>
          </Show>}
        </For>
        <Show when={dirs().length > 0 && files().length > 0}>
          <div class={css.divider} role="separator" />
        </Show>
        <For each={files()} keyed={file => file[0]}>{file =>
          <Show when={props.renamingPath === file()[0]} fallback={
            <Show
              when={props.onFile}
              fallback={
                <div class={css.fileRow}>
                  <FileText class={css.fileIcon} aria-hidden="true" />
                  <span class={css.itemLabel}>{file()[1]}</span>
                </div>
              }
            >
              <button type="button" class={css.item} disabled={props.folder.busy()}
                data-cut={props.cutPath === file()[0] ? "yes" : undefined}
                onClick={() => props.onFile?.(file()[0])}
                onContextMenu={e => {
                  if (!props.onFileContext) return;
                  e.stopPropagation();
                  props.onFileContext(e, file()[0], file()[1]);
                }}>
                <FileText class={css.fileIcon} aria-hidden="true" />
                <span class={css.itemLabel}>{file()[1]}</span>
              </button>
            </Show>
          }>
            <div class={css.renameRow}>
              <FileText class={css.fileIcon} aria-hidden="true" />
              <RenameInput initial={file()[1]} isDir={false}
                onCommit={next => props.onRenameCommit?.(file()[0], next)}
                onCancel={() => props.onRenameCancel?.()} />
            </div>
          </Show>}
        </For>
        <Show when={isEmpty()}>
          <p class={css.empty}>{props.includeFiles ? "항목이 없습니다." : "하위 폴더가 없습니다."}</p>
        </Show>
        <Show when={props.folder.busy() || props.folder.error()}>
          <p class={css.status} data-error={props.folder.error() ? "yes" : undefined} role="status">
            {props.folder.busy() ? "불러오는 중…" : props.folder.error()}
          </p>
        </Show>
        {props.children}
      </div>
      <div ref={thumb} class={css.thumb} aria-hidden="true"
        data-show={hasScroll() ? "yes" : undefined}
        data-active={scrolling() ? "yes" : undefined}
        onPointerDown={startDrag} onPointerMove={moveDrag}
        onPointerUp={endDrag} onPointerCancel={endDrag} onLostPointerCapture={endDrag} />
    </div>
  </div>;
}
