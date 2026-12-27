import ArrowUp from "@lucide/solid/icons/arrow-up";
import ChevronLeft from "@lucide/solid/icons/chevron-left";
import ChevronRight from "@lucide/solid/icons/chevron-right";
import { createMemo, createSignal, For, Show } from "solid-js";
import { deleteEntry, pasteEntry, renameEntry } from "../../../services/files";
import { FolderEntries, type FolderPageState } from "../../../shared/components/FolderEntries";
import { openMenu } from "../../../shared/interactions/contextMenu";
import {
  buildFileItemMenu,
  buildFolderEmptyMenu,
  buildFolderItemMenu,
  type FileBrowserMenuHandlers,
} from "../../../shared/interactions/menus";
import { addHomeItem, isImagePath, setHomeBackground } from "../state/bookmarks";
import { clearFileClipboard, copyToClipboard, cutToClipboard, fileClipboard } from "../state/fileClipboard";
import * as css from "./FolderView.css";

interface Crumb {
  label: string;
  path: string | null;
}

/** Splits a host path into clickable breadcrumb segments starting from "내 PC". */
function crumbsOf(raw: string | null): Crumb[] {
  const list: Crumb[] = [{ label: "내 PC", path: null }];
  if (!raw) return list;

  const trimmed = raw.replace(/[\\/]+$/, "");
  const winDrive = /^([A-Za-z]:)(?:[\\/](.*))?$/.exec(trimmed);
  if (winDrive) {
    const drive = winDrive[1]!;
    list.push({ label: drive, path: drive + "\\" });
    const rest = winDrive[2] ? winDrive[2].split(/[\\/]+/).filter(Boolean) : [];
    let acc = drive;
    for (const part of rest) {
      acc += "\\" + part;
      list.push({ label: part, path: acc });
    }
    return list;
  }

  if (raw.startsWith("/")) {
    list.push({ label: "/", path: "/" });
    const rest = trimmed.slice(1).split("/").filter(Boolean);
    let acc = "";
    for (const part of rest) {
      acc += "/" + part;
      list.push({ label: part, path: acc });
    }
    return list;
  }

  list.push({ label: raw, path: raw });
  return list;
}

/** A folder tab's listing with a breadcrumb bar, upward navigation, and right-click file actions. */
export function FolderView(props: {
  folder: FolderPageState;
  path: string | null;
  onNavigate: (path: string | null) => void;
  onOpenFile: (path: string) => void;
  onAddWorkspace?: (path: string, name: string) => void;
}) {
  const folder = props.folder;
  const currentPath = () => (props.path === null ? null : folder.path() ?? props.path);
  const crumbs = createMemo(() => crumbsOf(currentPath()), { name: "FolderView.crumbs" });
  const [renaming, setRenaming] = createSignal<string | null>(null);
  const refresh = () => void folder.browse(currentPath(), folder.offset());

  const handlers: FileBrowserMenuHandlers = {
    copyPath: path => { void navigator.clipboard.writeText(path).catch(() => {}); },
    rename: path => setRenaming(() => path),
    addToWorkspace: props.onAddWorkspace,
    pinToHome: (path, name) => { void addHomeItem({ title: name, address: path }); },
    setHomeBackground: path => { void setHomeBackground(path); },
    copy: path => copyToClipboard(path),
    cut: path => cutToClipboard(path),
    paste: () => {
      const clip = fileClipboard();
      const dest = currentPath();
      if (!clip || !dest) return;
      void pasteEntry(clip.path, dest, clip.mode === "cut").then(() => {
        if (clip.mode === "cut") clearFileClipboard();
        refresh();
      }).catch(() => {});
    },
    remove: path => {
      void deleteEntry(path).then(() => {
        if (fileClipboard()?.path === path) clearFileClipboard();
        refresh();
      }).catch(() => {});
    },
  };

  function commitRename(path: string, nextName: string) {
    setRenaming(() => null);
    void renameEntry(path, nextName).then(() => {
      if (fileClipboard()?.path === path) clearFileClipboard();
      refresh();
    }).catch(() => {});
  }

  function onFolderContext(e: MouseEvent, path: string, name: string) {
    e.preventDefault();
    const isRoot = currentPath() === null;
    openMenu(e.clientX, e.clientY, buildFolderItemMenu({ path, name, isRoot, handlers }));
  }

  function onFileContext(e: MouseEvent, path: string, name: string) {
    e.preventDefault();
    openMenu(e.clientX, e.clientY, buildFileItemMenu({ path, name, isImage: isImagePath(path), handlers }));
  }

  function onEmptyContext(e: MouseEvent) {
    if (currentPath() === null) return;
    e.preventDefault();
    openMenu(e.clientX, e.clientY, buildFolderEmptyMenu({ canPaste: fileClipboard() !== null, handlers }));
  }

  const cutPath = () => {
    const clip = fileClipboard();
    return clip?.mode === "cut" ? clip.path : null;
  };

  return <div class={css.frame}>
    <div class={css.bar}>
      <nav class={css.crumbs} aria-label="현재 경로">
        <For each={crumbs()} keyed={crumb => crumb.path}>{(crumb, index) => {
          const isLast = () => index() === crumbs().length - 1;
          return <>
            <Show when={index() > 0}>
              <ChevronRight class={css.sep} aria-hidden="true" />
            </Show>
            <button type="button" class={css.crumb} data-current={isLast() ? "yes" : undefined}
              disabled={folder.busy() || isLast()}
              onClick={() => props.onNavigate(crumb().path)}>
              {crumb().label}
            </button>
          </>;
        }}</For>
      </nav>
      <button type="button" class={css.up} aria-label="상위 폴더" data-tip="상위 폴더"
        disabled={currentPath() === null || folder.busy()}
        onClick={() => props.onNavigate(folder.page()?.parent ?? null)}>
        <ArrowUp aria-hidden="true" />
      </button>
    </div>
    <FolderEntries folder={folder} includeFiles
      onFolder={props.onNavigate}
      onFile={props.onOpenFile}
      onFolderContext={onFolderContext}
      onFileContext={onFileContext}
      onEmptyContext={onEmptyContext}
      renamingPath={renaming()}
      onRenameCommit={commitRename}
      onRenameCancel={() => setRenaming(() => null)}
      cutPath={cutPath()}>
      <Show when={folder.offset() > 0 || folder.page()?.more}>
        <div class={css.pager}>
          <button type="button" class={css.step} disabled={folder.busy() || folder.offset() === 0} onClick={folder.previous}>
            <ChevronLeft aria-hidden="true" />이전
          </button>
          <button type="button" class={css.step} disabled={folder.busy() || !folder.page()?.more} onClick={folder.next}>
            다음<ChevronRight aria-hidden="true" />
          </button>
        </div>
      </Show>
    </FolderEntries>
  </div>;
}
