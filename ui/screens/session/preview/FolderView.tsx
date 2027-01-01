import ChevronLeft from "@lucide/solid/icons/chevron-left";
import ChevronRight from "@lucide/solid/icons/chevron-right";
import Search from "@lucide/solid/icons/search";
import X from "@lucide/solid/icons/x";
import { createEffect, createMemo, createSignal, For, onSettled, Show } from "solid-js";
import { deleteEntry, pasteEntry, renameEntry } from "../../../services/files";
import { currentStatus } from "../../../services/host";
import { hostFolders, type Folder as FolderItem } from "../../../services/workspaces";
import { confirmDanger } from "../../../shared/components/DangerConfirm";
import { FileIcon } from "../../../shared/components/FileIcon";
import { PathCrumbs } from "../../../shared/components/PathCrumbs";
import type { FolderPageState } from "../../../shared/state/folderPage";
import { openedMenu, openMenu } from "../../../shared/interactions/contextMenu";
import { dragSource } from "../../../shared/interactions/drag";
import {
  buildFileItemMenu,
  buildFolderEmptyMenu,
  buildFolderItemMenu,
  type FileBrowserMenuHandlers,
} from "../../../shared/interactions/menus";
import { isUsingDefaultIcon, openFileIconPicker } from "../../../shared/state/fileIcons";
import { fileOpenTarget, setFileOpenTarget } from "../../../shared/state/fileOpenTarget";
import {
  diffStatsForFolder,
  gitOverviews,
  normalizeFsPath,
  prefetchGitOverview,
  type DiffCounts,
} from "../../../shared/state/gitOverviews";
import { addHomeItem, isImagePath, setHomeBackground } from "../state/bookmarks";
import { activeOverlayContext } from "../state/chatFileOverlay";
import { clearFileClipboard, copyToClipboard, cutToClipboard, fileClipboard } from "../state/fileClipboard";
import { reloadOpenDocuments } from "../state/fileDocument";
import {
  forgetFolderPath,
  isFolderExpanded,
  pruneMissingFolders,
  toggleFolderExpanded,
} from "../state/folderTreeState";
import { FolderSearch } from "./FolderSearch";
import * as css from "./FolderView.css";

interface CachedBranch { dirs: FolderItem[]; files: FolderItem[]; more: boolean }

function RenameInput(props: {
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
    autocomplete="off" aria-label="새 이름"
    onClick={e => e.stopPropagation()}
    onContextMenu={e => e.stopPropagation()}
    onBlur={() => finish(true)}
    onKeyDown={e => {
      if (e.key === "Enter") { e.preventDefault(); finish(true); }
      else if (e.key === "Escape") { e.preventDefault(); finish(false); }
    }} />;
}

/** A folder tab's tree listing with a breadcrumb bar, inline expand/collapse, git +/- stats, and file actions. */
export function FolderView(props: {
  folder: FolderPageState;
  path: string | null;
  workspaceId: string | null;
  reloadSeq?: number;
  onNavigate: (path: string | null) => void;
  onOpenFile: (path: string, line?: number) => void;
  onAddWorkspace?: (path: string, name: string) => void;
}) {
  const currentPath = createMemo(() => (props.path === null ? null : props.folder.path() ?? props.path), { name: "FolderView.currentPath" });
  const [renaming, setRenaming] = createSignal<string | null>(null);
  const [menuPath, setMenuPath] = createSignal<string | null>(null);
  const [deletingPath, setDeletingPath] = createSignal<string | null>(null);
  const [branchReload, setBranchReload] = createSignal(0);
  const [searchOpen, setSearchOpen] = createSignal(false);
  const effectiveReload = createMemo(() => (props.reloadSeq ?? 0) + branchReload(), { name: "FolderView.effectiveReload" });
  const isHighlighted = (entryPath: string) => menuPath() === entryPath || deletingPath() === entryPath;

  createEffect(openedMenu, menu => {
    if (!menu) setMenuPath(() => null);
  });

  const branchCache = new Map<string, CachedBranch>();
  let list!: HTMLDivElement;

  const rootDirs = () => props.folder.page()?.entries ?? [];
  const rootFiles = () => props.folder.page()?.files ?? [];
  const isEmpty = () => !props.folder.busy() && rootDirs().length === 0 && rootFiles().length === 0;

  createEffect(currentPath, path => {
    if (list) list.scrollTop = 0;
    if (path === null) setSearchOpen(() => false);
    if (path) prefetchGitOverview(path);
  });

  const diffStats = createMemo(() => diffStatsForFolder(gitOverviews(), currentPath()), { name: "FolderView.diffStats" });
  const statsOf = (entryPath: string): DiffCounts | undefined => diffStats().get(normalizeFsPath(entryPath));

  createEffect(
    () => ({ page: props.folder.page(), offset: props.folder.offset(), wsId: props.workspaceId }),
    ({ page, offset, wsId }) => {
      if (!page || offset !== 0) return;
      if (!page.more || (page.files !== undefined && page.files.length > 0)) {
        pruneMissingFolders(wsId, page.current?.[0] ?? null, page.entries.map(e => e[0]));
      }
    },
  );

  function refreshAll() {
    void props.folder.browse(currentPath(), props.folder.offset());
    setBranchReload(n => n + 1);
  }

  const handlers: FileBrowserMenuHandlers = {
    setOpenTarget: target => {
      const ctx = activeOverlayContext();
      if (ctx) setFileOpenTarget(ctx, target);
    },
    changeIcon: (path, name, folder, pattern, open) => openFileIconPicker({ path, name, folder, pattern, open }),
    copyPath: path => { void navigator.clipboard.writeText(path).catch(() => {}); },
    rename: path => setRenaming(() => path),
    addToWorkspace: props.onAddWorkspace,
    pinToHome: (path, name) => { void addHomeItem({ title: name, address: path }); },
    setHomeBackground: path => { void setHomeBackground(path); },
    copy: path => copyToClipboard(path),
    cut: path => cutToClipboard(path),
    paste: () => {
      const clip = fileClipboard(), dest = currentPath();
      if (!clip || !dest) return;
      void pasteEntry(clip.path, dest, clip.mode === "cut").then(() => {
        if (clip.mode === "cut") { forgetFolderPath(props.workspaceId, clip.path); clearFileClipboard(); }
        refreshAll();
      }).catch(() => {});
    },
    remove: (path, _name, isDir) => {
      setDeletingPath(() => path);
      void confirmDanger({
        title: isDir ? "1개 폴더를 삭제할까요?" : "1개 파일을 삭제할까요?",
        description: isDir
          ? "폴더와 안의 항목이 모두 삭제돼요."
          : "삭제하면 되돌릴 수 없어요.",
        confirmLabel: isDir ? "폴더 삭제" : "파일 삭제",
      }).then(ok => {
        if (!ok) return;
        return deleteEntry(path).then(() => {
          forgetFolderPath(props.workspaceId, path);
          branchCache.delete(path);
          if (fileClipboard()?.path === path) clearFileClipboard();
          refreshAll();
        }).catch(() => {});
      }).finally(() => {
        setDeletingPath(cur => (cur === path ? null : cur));
      });
    },
  };

  function commitRename(path: string, nextName: string) {
    setRenaming(() => null);
    void renameEntry(path, nextName).then(() => {
      forgetFolderPath(props.workspaceId, path);
      branchCache.delete(path);
      if (fileClipboard()?.path === path) clearFileClipboard();
      refreshAll();
    }).catch(() => {});
  }

  const cutPath = () => { const clip = fileClipboard(); return clip?.mode === "cut" ? clip.path : null; };

  const openFileMenu = (x: number, y: number, path: string, name: string) => {
    setMenuPath(() => path);
    const ctx = activeOverlayContext();
    openMenu(x, y, buildFileItemMenu({
      path,
      name,
      isImage: isImagePath(path),
      isDefaultIcon: isUsingDefaultIcon(path, false),
      openTarget: ctx ? fileOpenTarget(ctx) : undefined,
      handlers,
    }));
  };

  const openFolderMenu = (x: number, y: number, path: string, name: string, isRoot: boolean, isOpen: boolean) => {
    setMenuPath(() => path);
    openMenu(x, y, buildFolderItemMenu({
      path,
      name,
      isRoot,
      isDefaultIcon: isUsingDefaultIcon(path, true),
      isOpen,
      handlers,
    }));
  };

  function DiffBadge(p: { path: string }) {
    return <Show when={statsOf(p.path)}>{s =>
      <span class={css.diffMeta}>
        <span class={css.diffPlus}>+{s().added}</span> <span class={css.diffMinus}>−{s().removed}</span>
      </span>}
    </Show>;
  }

  function TreeEntries(p: { dirs: FolderItem[]; files: FolderItem[]; isRootLevel: boolean }) {
    return <>
      <For each={p.dirs} keyed={entry => entry[0]}>{entry => {
        const dirPath = () => entry()[0], dirName = () => entry()[1];
        const isOpen = createMemo(() => isFolderExpanded(props.workspaceId, dirPath()), { name: "FolderView.isOpen" });
        return <div class={css.folderGroup}>
          <Show when={renaming() === dirPath()} fallback={
            <div class={css.folderRow} data-cut={cutPath() === dirPath() ? "yes" : undefined} data-selected={isHighlighted(dirPath()) ? "yes" : undefined}>
              <div role="button" tabindex={0} class={css.folderToggle} aria-expanded={isOpen() ? "true" : "false"}
                onKeyDown={e => { if (e.key === "Enter" || e.key === " ") { e.preventDefault(); toggleFolderExpanded(props.workspaceId, dirPath()); } }}
                onClick={() => toggleFolderExpanded(props.workspaceId, dirPath())}
                onPointerDown={e => {
                  if (!e.isPrimary) return;
                  const el = e.currentTarget as HTMLElement;
                  dragSource(e, { kind: "folderPath", id: dirPath() }, {
                    copy: () => el,
                    hold: (x, y) => openFolderMenu(x, y, dirPath(), dirName(), p.isRootLevel && currentPath() === null, isOpen()),
                  });
                }}
                onContextMenu={e => {
                  e.preventDefault(); e.stopPropagation();
                  openFolderMenu(e.clientX, e.clientY, dirPath(), dirName(), p.isRootLevel && currentPath() === null, isOpen());
                }}>
                <ChevronRight class={css.treeChevron} data-open={isOpen() ? "yes" : undefined} aria-hidden="true" />
                <span class={css.folderIcon} aria-hidden="true"><FileIcon path={dirPath()} folder open={isOpen()} /></span>
                <span class={css.label}>{dirName()}</span>
                <DiffBadge path={dirPath()} />
              </div>
              <button type="button" class={css.enterBtn} aria-label="폴더 열기" data-tip="폴더 열기"
                disabled={props.folder.busy()}
                onClick={e => { e.stopPropagation(); props.onNavigate(dirPath()); }}>
                <ChevronRight aria-hidden="true" />
              </button>
            </div>
          }>
            <div class={css.renameRow}>
              <span class={css.folderIcon} aria-hidden="true"><FileIcon path={dirPath()} folder /></span>
              <RenameInput initial={dirName()} isDir
                onCommit={next => commitRename(dirPath(), next)}
                onCancel={() => setRenaming(() => null)} />
            </div>
          </Show>
          <Show when={isOpen()}><FolderBranch path={dirPath()} /></Show>
        </div>;
      }}</For>
      <For each={p.files} keyed={file => file[0]}>{file => {
        const filePath = () => file()[0], fileName = () => file()[1];
        return <Show when={renaming() === filePath()} fallback={
          <div role="button" tabindex={0} class={css.fileBtn} data-cut={cutPath() === filePath() ? "yes" : undefined} data-selected={isHighlighted(filePath()) ? "yes" : undefined}
            onKeyDown={e => { if (e.key === "Enter" || e.key === " ") { e.preventDefault(); props.onOpenFile(filePath()); } }}
            onClick={() => props.onOpenFile(filePath())}
            onPointerDown={e => {
              if (!e.isPrimary) return;
              const el = e.currentTarget as HTMLElement;
              dragSource(e, { kind: "filePath", id: filePath() }, {
                copy: () => el,
                hold: (x, y) => openFileMenu(x, y, filePath(), fileName()),
              });
            }}
            onContextMenu={e => {
              e.preventDefault(); e.stopPropagation();
              openFileMenu(e.clientX, e.clientY, filePath(), fileName());
            }}>
            <span class={css.fileSpacer} aria-hidden="true" />
            <FileIcon path={filePath()} class={css.fileIcon} />
            <span class={css.label}>{fileName()}</span>
            <DiffBadge path={filePath()} />
          </div>
        }>
          <div class={css.renameRow}>
            <span class={css.fileSpacer} aria-hidden="true" />
            <FileIcon path={filePath()} class={css.fileIcon} />
            <RenameInput initial={fileName()} isDir={false}
              onCommit={next => commitRename(filePath(), next)}
              onCancel={() => setRenaming(() => null)} />
          </div>
        </Show>;
      }}</For>
    </>;
  }

  function FolderBranch(p: { path: string }) {
    const [dirs, setDirs] = createSignal<FolderItem[]>([]);
    const [files, setFiles] = createSignal<FolderItem[]>([]);
    const [more, setMore] = createSignal(false);
    const [loading, setLoading] = createSignal(false);
    const [loadingMore, setLoadingMore] = createSignal(false);
    const [error, setError] = createSignal("");
    const [loadedOnce, setLoadedOnce] = createSignal(false);

    let seq = 0, curDirs: FolderItem[] = [], curFiles: FolderItem[] = [];

    async function loadBranch(targetPath: string, wsId: string | null, append: boolean) {
      const mine = ++seq;
      const start = append ? curDirs.length + curFiles.length : 0;
      if (append) {
        setLoadingMore(() => true);
      } else {
        const cached = branchCache.get(targetPath);
        if (cached) {
          curDirs = cached.dirs; curFiles = cached.files;
          setDirs(() => cached.dirs); setFiles(() => cached.files); setMore(() => cached.more); setLoadedOnce(() => true);
        }
        setLoading(() => !cached);
        setError(() => "");
      }
      try {
        const res = await hostFolders(targetPath, start, true);
        if (mine !== seq) return;
        curDirs = append ? [...curDirs, ...res.entries] : res.entries;
        curFiles = append ? [...curFiles, ...(res.files ?? [])] : (res.files ?? []);
        branchCache.set(targetPath, { dirs: curDirs, files: curFiles, more: res.more });
        setDirs(() => curDirs); setFiles(() => curFiles); setMore(() => res.more); setLoadedOnce(() => true);
        if (!res.more || curFiles.length > 0) pruneMissingFolders(wsId, targetPath, curDirs.map(e => e[0]));
      } catch (e) {
        if (mine !== seq || e === "OFFLINE" || currentStatus().link !== "open") return;
        if (e === "DENIED") { setError(() => "권한이 필요합니다."); return; }
        branchCache.delete(targetPath);
        forgetFolderPath(wsId, targetPath);
      } finally {
        if (mine === seq) { setLoading(() => false); setLoadingMore(() => false); }
      }
    }

    createEffect(
      () => ({ path: p.path, wsId: props.workspaceId, reload: effectiveReload() }),
      ({ path, wsId }) => { void loadBranch(path, wsId, false); return () => { seq++; }; },
    );

    const branchEmpty = () => loadedOnce() && !loading() && !error() && dirs().length === 0 && files().length === 0;

    return <div class={css.treeBranch}>
      <TreeEntries dirs={dirs()} files={files()} isRootLevel={false} />
      <Show when={loading()}><p class={css.branchNote}>불러오는 중…</p></Show>
      <Show when={error()}><p class={css.branchNote} data-error="yes">{error()}</p></Show>
      <Show when={branchEmpty()}><p class={css.branchNote}>비어 있음</p></Show>
      <Show when={more()}>
        <button type="button" class={css.loadMore} disabled={loadingMore()}
          onClick={() => void loadBranch(p.path, props.workspaceId, true)}>
          {loadingMore() ? "불러오는 중…" : "더 보기"}
        </button>
      </Show>
    </div>;
  }

  return <div class={css.frame}>
    <PathCrumbs
      class={css.bar}
      path={currentPath()}
      parent={props.folder.page()?.parent ?? null}
      disabled={props.folder.busy()}
      onNavigate={props.onNavigate}
      trailing={
        <button type="button" class={css.searchBtn}
          data-active={searchOpen() ? "yes" : undefined}
          aria-pressed={searchOpen() ? "true" : "false"}
          aria-label={searchOpen() ? "검색 닫기" : "폴더 내 검색"}
          data-tip={searchOpen() ? "검색 닫기" : "폴더 내 검색"}
          disabled={currentPath() === null}
          onClick={() => setSearchOpen(v => !v)}>
          <Show when={searchOpen()} fallback={<Search aria-hidden="true" />}><X aria-hidden="true" /></Show>
        </button>
      }
    />
    <Show when={searchOpen() && currentPath()} fallback={
      <div class={css.card} ref={list} aria-busy={props.folder.busy() ? "true" : "false"}
        onContextMenu={e => {
          if (currentPath() === null) return;
          e.preventDefault();
          openMenu(e.clientX, e.clientY, buildFolderEmptyMenu({ canPaste: fileClipboard() !== null, handlers }));
        }}>
        <TreeEntries dirs={rootDirs()} files={rootFiles()} isRootLevel />
        <Show when={isEmpty()}><p class={css.empty}>항목이 없습니다.</p></Show>
        <Show when={props.folder.busy() || props.folder.error()}>
          <p class={css.status} data-error={props.folder.error() ? "yes" : undefined} role="status">
            {props.folder.busy() ? "불러오는 중…" : props.folder.error()}
          </p>
        </Show>
        <Show when={props.folder.offset() > 0 || props.folder.page()?.more}>
          <div class={css.pager}>
            <button type="button" class={css.step} disabled={props.folder.busy() || props.folder.offset() === 0} onClick={props.folder.previous}>
              <ChevronLeft aria-hidden="true" />이전
            </button>
            <button type="button" class={css.step} disabled={props.folder.busy() || !props.folder.page()?.more} onClick={props.folder.next}>
              다음<ChevronRight aria-hidden="true" />
            </button>
          </div>
        </Show>
      </div>
    }>
      {root => <FolderSearch
        rootPath={root()}
        statsOf={statsOf}
        onOpenFile={props.onOpenFile}
        onFileContextMenu={openFileMenu}
        onReplaced={changed => {
          refreshAll();
          void reloadOpenDocuments(root(), changed);
        }}
        onClose={() => setSearchOpen(() => false)} />}
    </Show>
  </div>;
}
