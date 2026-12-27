import ArrowUp from "@lucide/solid/icons/arrow-up";
import ChevronLeft from "@lucide/solid/icons/chevron-left";
import ChevronRight from "@lucide/solid/icons/chevron-right";
import FolderOpen from "@lucide/solid/icons/folder-open";
import HardDrive from "@lucide/solid/icons/hard-drive";
import X from "@lucide/solid/icons/x";
import { createSignal, onSettled, Show } from "solid-js";
import { activeHost, can } from "../../services/host";
import { localDesktop } from "../../services/host";
import { pickNativeFolder, type Folder } from "../../services/workspaces";
import { attachSheetPull, type SheetPullHandle } from "../interactions/sheetPull";
import { shouldReduceMotion } from "../state/settings";
import { responsive } from "../tokens/responsive";
import { createFolderPage, FolderEntries } from "./FolderEntries";
import * as css from "./FolderPicker.css";

export interface BrowseOptions {
  initialPath?: string | null;
  title?: string;
  confirmLabel?: string;
}

const [request, setRequest] = createSignal<BrowseOptions | null>(null);
let resolve: ((folder: Folder | null) => void) | undefined;

function openBrowser(options: BrowseOptions) {
  if (resolve) return Promise.resolve(null);
  return new Promise<Folder | null>(done => {
    resolve = done;
    setRequest(() => options);
  });
}

/** Picks a folder for creating or switching a workspace. */
export function pickWorkspaceFolder() {
  if (!activeHost.canNow("manage") || resolve) return Promise.resolve(null);
  if (localDesktop) return pickNativeFolder();
  return openBrowser({
    initialPath: null,
    title: "폴더 선택",
    confirmLabel: "이 폴더 선택",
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
  let pullHandle: SheetPullHandle | undefined;
  const folder = createFolderPage(false);
  const compactMedia = window.matchMedia(responsive.compact);
  const dismiss = () => {
    if (pullHandle) pullHandle.dismiss();
    else finish(null);
  };

  onSettled(() => {
    pullHandle = attachSheetPull(dialog, {
      enabled: () => compactMedia.matches,
      onDismiss: () => finish(null),
      reducedMotion: shouldReduceMotion,
    });
    dialog.showModal();
    void folder.browse(props.options.initialPath ?? null);
    return () => {
      pullHandle?.stop();
      pullHandle = undefined;
      dialog.close();
      if (resolve) finish(null);
    };
  });

  const path = folder.path;
  const busy = folder.busy;
  const heading = () => props.options.title ?? "폴더 선택";
  const confirmText = () => props.options.confirmLabel ?? "이 폴더 선택";

  return (
    <dialog
      ref={dialog}
      class={css.dialog}
      aria-label={heading()}
      onClick={e => { if (e.target === dialog) dismiss(); }}
      onCancel={e => { e.preventDefault(); dismiss(); }}
    >
      <span class={css.grabber} aria-hidden="true" />
      <header class={css.header}>
        <span class={css.badge} aria-hidden="true"><FolderOpen /></span>
        <strong class={css.title}>{heading()}</strong>
        <button type="button" class={css.closeButton} aria-label="닫기" onClick={dismiss}>
          <X aria-hidden="true" />
        </button>
      </header>

      <div class={css.toolbar}>
        <button type="button" class={css.navChip} disabled={busy()} onClick={() => void folder.browse(null)}>
          <HardDrive aria-hidden="true" />내 PC
        </button>
        <button type="button" class={css.navChip} disabled={!path() || busy()} onClick={() => void folder.browse(folder.page()?.parent ?? null)}>
          <ArrowUp aria-hidden="true" />상위
        </button>
        <p class={css.pathBar} data-tip={path() ?? undefined}>{path() ?? "홈 및 드라이브"}</p>
      </div>

      <FolderEntries folder={folder} includeFiles={false} onFolder={next => void folder.browse(next)} />

      <footer class={css.footer}>
        <Show when={folder.offset() > 0}>
          <button type="button" class={css.navChip} disabled={busy()} onClick={folder.previous}>
            <ChevronLeft aria-hidden="true" />이전
          </button>
        </Show>
        <Show when={folder.page()?.more}>
          <button type="button" class={css.navChip} disabled={busy()} onClick={folder.next}>
            다음<ChevronRight aria-hidden="true" />
          </button>
        </Show>
        <span class={css.spacer} />
        <button type="button" class={css.ghostButton} onClick={() => finish(null)}>취소</button>
        <button type="button" class={css.primaryButton} disabled={busy() || !path() || !can("manage")} onClick={() => finish(folder.page()?.current ?? null)}>
          {confirmText()}
        </button>
      </footer>
    </dialog>
  );
}
