import ChevronLeft from "@lucide/solid/icons/chevron-left";
import ChevronRight from "@lucide/solid/icons/chevron-right";
import FolderOpen from "@lucide/solid/icons/folder-open";
import X from "@lucide/solid/icons/x";
import { createEffect, createSignal, For, onSettled, Show } from "solid-js";
import { activeHost, can, localDesktop } from "../../services/host";
import { pickNativeFolder, type Folder } from "../../services/workspaces";
import { attachSheetPull, type SheetPullHandle } from "../interactions/sheetPull";
import { createFolderPage } from "../state/folderPage";
import { shouldReduceMotion } from "../state/settings";
import { responsive } from "../tokens/responsive";
import { FileIcon } from "./FileIcon";
import { PathCrumbs } from "./PathCrumbs";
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
  let list!: HTMLDivElement;
  let pullHandle: SheetPullHandle | undefined;
  const folder = createFolderPage(false);
  const compactMedia = window.matchMedia(responsive.compact);
  const dismiss = () => {
    if (pullHandle) pullHandle.dismiss();
    else finish(null);
  };

  createEffect(folder.page, () => {
    if (list) list.scrollTop = 0;
  });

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
  const dirs = () => folder.page()?.entries ?? [];
  const isEmpty = () => !busy() && dirs().length === 0;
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

      <PathCrumbs
        class={css.crumbsBar}
        path={path()}
        parent={folder.page()?.parent ?? null}
        disabled={busy()}
        onNavigate={next => void folder.browse(next)}
      />

      <div class={css.card} ref={list} aria-busy={busy() ? "true" : "false"}>
        <For each={dirs()} keyed={entry => entry[0]}>{entry =>
          <button
            type="button"
            class={css.item}
            disabled={busy()}
            onClick={() => void folder.browse(entry()[0])}
          >
            <span class={css.folderIcon} aria-hidden="true">
              <FileIcon path={entry()[0]} folder />
            </span>
            <span class={css.label}>{entry()[1]}</span>
            <ChevronRight class={css.chevron} aria-hidden="true" />
          </button>}
        </For>
        <Show when={isEmpty()}>
          <p class={css.empty}>하위 폴더가 없습니다.</p>
        </Show>
        <Show when={busy() || folder.error()}>
          <p class={css.status} data-error={folder.error() ? "yes" : undefined} role="status">
            {busy() ? "불러오는 중…" : folder.error()}
          </p>
        </Show>
      </div>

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
