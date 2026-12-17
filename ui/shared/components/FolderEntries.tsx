import ChevronRight from "@lucide/solid/icons/chevron-right";
import FileText from "@lucide/solid/icons/file-text";
import FolderIcon from "@lucide/solid/icons/folder";
import type { JSX } from "@solidjs/web";
import { createEffect, createSignal, For, Show } from "solid-js";
import { hostFolders, type FolderPage } from "../../services/workspaces";
import * as css from "./FolderEntries.css";

/** Rows a host folder read returns at most; the next ones are another page. */
export const FOLDER_PAGE = 100;

/** One host folder's listing, read a page at a time. `path` null is the home and drives list. */
export function createFolderPage(includeFiles: boolean) {
  const [page, setPage] = createSignal<FolderPage>();
  const [busy, setBusy] = createSignal(false);
  const [error, setError] = createSignal("");
  const [offset, setOffset] = createSignal(0);
  let seq = 0;

  async function browse(path: string | null, start = 0) {
    const mine = ++seq;
    setBusy(() => true);
    setError(() => "");
    try {
      const result = await hostFolders(path, start, includeFiles);
      if (mine !== seq) return;
      setPage(() => result);
      setOffset(() => start);
    } catch (e) {
      if (mine !== seq) return;
      setError(() => e === "OFFLINE" ? "PC 연결이 끊어졌습니다." : e === "DENIED" ? "완전 권한이 필요합니다." : "이 위치를 읽을 수 없습니다.");
    } finally {
      if (mine === seq) setBusy(() => false);
    }
  }

  const path = () => page()?.current?.[0] ?? null;
  return {
    page, busy, error, offset, browse, path,
    previous: () => void browse(path(), Math.max(0, offset() - FOLDER_PAGE)),
    next: () => void browse(path(), offset() + FOLDER_PAGE),
  };
}

export type FolderPageState = ReturnType<typeof createFolderPage>;

/** The listing: folders, then files when they are included. A file is a button only with `onFile`.
 * `children` scroll with it, after the rows. */
export function FolderEntries(props: {
  folder: FolderPageState;
  includeFiles: boolean;
  onFolder: (path: string) => void;
  onFile?: (path: string) => void;
  children?: JSX.Element;
}) {
  let body!: HTMLDivElement;
  const dirs = () => props.folder.page()?.entries ?? [];
  const files = () => props.includeFiles ? (props.folder.page()?.files ?? []) : [];
  const isEmpty = () => !props.folder.busy() && dirs().length === 0 && files().length === 0;
  createEffect(props.folder.page, () => { body.scrollTop = 0; });

  return <div class={css.body} ref={body} aria-busy={props.folder.busy() ? "true" : "false"}>
    <div class={css.card}>
      <For each={dirs()}>{entry =>
        <button type="button" class={css.item} disabled={props.folder.busy()} onClick={() => props.onFolder(entry[0])}>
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
          when={props.onFile}
          fallback={
            <div class={css.fileRow}>
              <FileText class={css.fileIcon} aria-hidden="true" />
              <span class={css.itemLabel}>{file[1]}</span>
            </div>
          }
        >
          <button type="button" class={css.item} disabled={props.folder.busy()} onClick={() => props.onFile?.(file[0])}>
            <FileText class={css.fileIcon} aria-hidden="true" />
            <span class={css.itemLabel}>{file[1]}</span>
          </button>
        </Show>}
      </For>
      <Show when={isEmpty()}>
        <p class={css.empty}>{props.includeFiles ? "항목이 없습니다." : "하위 폴더가 없습니다."}</p>
      </Show>
    </div>
    <Show when={props.folder.busy() || props.folder.error()}>
      <p class={css.status} data-error={props.folder.error() ? "yes" : undefined} role="status">
        {props.folder.busy() ? "불러오는 중…" : props.folder.error()}
      </p>
    </Show>
    {props.children}
  </div>;
}
