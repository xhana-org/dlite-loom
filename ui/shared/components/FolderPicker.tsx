import ArrowUp from "@lucide/solid/icons/arrow-up";
import ChevronLeft from "@lucide/solid/icons/chevron-left";
import ChevronRight from "@lucide/solid/icons/chevron-right";
import FileText from "@lucide/solid/icons/file-text";
import FolderIcon from "@lucide/solid/icons/folder";
import FolderOpen from "@lucide/solid/icons/folder-open";
import HardDrive from "@lucide/solid/icons/hard-drive";
import X from "@lucide/solid/icons/x";
import { createSignal, For, onSettled, Show } from "solid-js";
import { can } from "../../services/host";
import { native } from "../../services/native";
import { hostFolders, pickNativeFolder, type Folder, type FolderPage } from "../../services/workspaces";
import * as css from "./FolderPicker.css";

export type BrowseMode = "folder" | "file";

export interface BrowseOptions {
  /** "folder": directories only (e.g. workspace creation). "file": directories and files. */
  mode: BrowseMode;
  initialPath?: string | null;
  title?: string;
  confirmLabel?: string;
  /** Optional handler when a file row is clicked in "file" mode. */
  onOpenFile?: (path: string) => void;
}

const [request, setRequest] = createSignal<BrowseOptions | null>(null);
let resolve: ((folder: Folder | null) => void) | undefined;

/** Opens the in-app directory/file browser with the requested mode and options. */
export function openBrowser(options: BrowseOptions) {
  if (resolve) return Promise.resolve(null);
  return new Promise<Folder | null>(done => {
    resolve = done;
    setRequest(() => options);
  });
}

/** Picks a folder for creating or switching a workspace (folder-only mode). */
export function pickWorkspaceFolder() {
  if (!can("manage") || resolve) return Promise.resolve(null);
  if (native) return pickNativeFolder();
  return openBrowser({
    mode: "folder",
    initialPath: null,
    title: "폴더 선택",
    confirmLabel: "이 폴더 선택",
  });
}

/** Opens the in-app browser at `path` in file-browsing mode (directories + files). */
export function browseFolder(path: string, options?: { onOpenFile?: (filePath: string) => void }) {
  return openBrowser({
    mode: "file",
    initialPath: path,
    title: "폴더 탐색",
    confirmLabel: "이 폴더 선택",
    onOpenFile: options?.onOpenFile,
  });
}

function finish(folder: Folder | null) {
  resolve?.(folder);
  resolve = undefined;
  setRequest(() => null);
}

export function FolderPicker() {
  return <Show when={request()} keyed>{opts => <Browser options={opts} />}</Show>;
}

function Browser(props: { options: BrowseOptions }) {
  let dialog!: HTMLDialogElement;
  let body!: HTMLDivElement;
  const includeFiles = props.options.mode === "file";
  const [page, setPage] = createSignal<FolderPage>();
  const [busy, setBusy] = createSignal(false);
  const [error, setError] = createSignal("");
  const [offset, setOffset] = createSignal(0);

  async function browse(path: string | null, start = 0) {
    setBusy(() => true);
    setError(() => "");
    try {
      const result = await hostFolders(path, start, includeFiles);
      setPage(() => result);
      setOffset(() => start);
      body.scrollTop = 0;
    } catch (e) {
      setError(() => e === "OFFLINE" ? "PC 연결이 끊어졌습니다." : e === "DENIED" ? "완전 권한이 필요합니다." : "이 위치를 읽을 수 없습니다.");
    } finally {
      setBusy(() => false);
    }
  }

  onSettled(() => {
    dialog.showModal();
    void browse(props.options.initialPath ?? null);
    return () => { dialog.close(); if (resolve) finish(null); };
  });

  const path = () => page()?.current?.[0] ?? null;
  const dirs = () => page()?.entries ?? [];
  const files = () => includeFiles ? (page()?.files ?? []) : [];
  const isEmpty = () => !busy() && dirs().length === 0 && files().length === 0;
  const heading = () => props.options.title ?? (includeFiles ? "폴더 탐색" : "폴더 선택");
  const confirmText = () => props.options.confirmLabel ?? "이 폴더 선택";

  return (
    <dialog
      ref={dialog}
      class={css.dialog}
      aria-label={heading()}
      onClick={e => { if (e.target === dialog) finish(null); }}
      onCancel={e => { e.preventDefault(); finish(null); }}
    >
      <header class={css.header}>
        <span class={css.badge} aria-hidden="true"><FolderOpen /></span>
        <strong class={css.title}>{heading()}</strong>
        <button type="button" class={css.closeButton} aria-label="닫기" onClick={() => finish(null)}>
          <X aria-hidden="true" />
        </button>
      </header>

      <div class={css.toolbar}>
        <button type="button" class={css.navChip} disabled={busy()} onClick={() => void browse(null)}>
          <HardDrive aria-hidden="true" />내 PC
        </button>
        <button type="button" class={css.navChip} disabled={!path() || busy()} onClick={() => void browse(page()?.parent ?? null)}>
          <ArrowUp aria-hidden="true" />상위
        </button>
        <p class={css.pathBar} data-tip={path() ?? undefined}>{path() ?? "홈 및 드라이브"}</p>
      </div>

      <div class={css.body} ref={body} aria-busy={busy() ? "true" : "false"}>
        <div class={css.card}>
          <For each={dirs()}>{entry =>
            <button type="button" class={css.item} disabled={busy()} onClick={() => void browse(entry[0])}>
              <FolderIcon class={css.folderIcon} aria-hidden="true" />
              <span class={css.itemLabel}>{entry[1]}</span>
              <ChevronRight class={css.chevron} aria-hidden="true" />
            </button>}
          </For>
          <Show when={dirs().length > 0 && files().length > 0}>
            <div class={css.divider} role="separator" />
          </Show>
          <For each={files()}>{file =>
            <Show
              when={props.options.onOpenFile}
              fallback={
                <div class={css.fileRow}>
                  <FileText class={css.fileIcon} aria-hidden="true" />
                  <span class={css.itemLabel}>{file[1]}</span>
                </div>
              }
            >{openFile =>
              <button type="button" class={css.item} disabled={busy()} onClick={() => openFile()(file[0])}>
                <FileText class={css.fileIcon} aria-hidden="true" />
                <span class={css.itemLabel}>{file[1]}</span>
              </button>}
            </Show>}
          </For>
          <Show when={isEmpty()}>
            <p class={css.empty}>{includeFiles ? "항목이 없습니다." : "하위 폴더가 없습니다."}</p>
          </Show>
        </div>
        <Show when={busy() || error()}>
          <p class={css.status} data-error={error() ? "yes" : undefined} role="status">
            {busy() ? "불러오는 중…" : error()}
          </p>
        </Show>
      </div>

      <footer class={css.footer}>
        <Show when={offset() > 0}>
          <button type="button" class={css.navChip} disabled={busy()} onClick={() => void browse(path(), Math.max(0, offset() - 100))}>
            <ChevronLeft aria-hidden="true" />이전
          </button>
        </Show>
        <Show when={page()?.more}>
          <button type="button" class={css.navChip} disabled={busy()} onClick={() => void browse(path(), offset() + 100)}>
            다음<ChevronRight aria-hidden="true" />
          </button>
        </Show>
        <span class={css.spacer} />
        <button type="button" class={css.ghostButton} onClick={() => finish(null)}>취소</button>
        <button type="button" class={css.primaryButton} disabled={busy() || !path() || !can("manage")} onClick={() => finish(page()?.current ?? null)}>
          {confirmText()}
        </button>
      </footer>
    </dialog>
  );
}
