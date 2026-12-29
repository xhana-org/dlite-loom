import FileX from "@lucide/solid/icons/file-x";
import { createEffect, createMemo, Show } from "solid-js";
import { createFolderPage } from "../../../shared/components/FolderEntries";
import { localDesktop } from "../../../services/host";
import { isWeb, titleOf } from "../state/previewView";
import { activeOverlayContext, openChatFileOverlay } from "../state/chatFileOverlay";
import { setWorkspaceFolderPath, workspaceFolderPath } from "../state/folderTreeState";
import { fileOpenTarget } from "../../../shared/state/fileOpenTarget";
import { responsive } from "../../../shared/tokens/responsive";
import { navigate, replace, shownFolder, shownSessionId, shownWorkspaceId, viewOf, type SessionPreviews } from "../state/views";
import { FILE_ERROR_REASON, SourceView } from "../SourcePreview";
import { DiffTimeline, type Timeline } from "./DiffTimeline";
import { FolderView } from "./FolderView";
import { beside, isAbsolute } from "./markdownFile";
import { PluginView } from "./PluginView";
import { WebView } from "./WebView";
import * as css from "./ViewBody.css";

/** What an open view shows, in a preview tab or pinned beside the chat alike. */
export function ViewBody(props: {
  id: string;
  /** On screen, with nothing over it. */
  shown: boolean;
  /** A plugin's frame runs, shown or not. */
  running: boolean;
  timeline: Timeline;
  /** The preview controller: where a file picked here opens. */
  previews: SessionPreviews | null;
  onAddWorkspace?: (path: string, name: string) => void;
}) {
  const open = createMemo(() => viewOf(props.id), { name: "ViewBody.open" });
  const view = createMemo(() => open()?.view ?? null, { name: "ViewBody.view" });
  const loads = createMemo(() => open()?.loads ?? 0, { name: "ViewBody.loads" });
  /** A plugin's frame starts over with its name and each reload. */
  const plugin = createMemo(() => { const v = view(); return v?.kind === "plugin" ? loads() + "/" + v.name : null; }, { name: "ViewBody.plugin" });
  const file = () => { const v = view(); return v?.kind === "file" ? v.source : null; };
  const web = () => { const v = view(); return v?.kind === "web" ? v : null; };
  const none = () => { const v = view(); return v?.kind === "none" ? v : null; };
  const kind = () => view()?.kind ?? null;
  /** A link in a file: a path as it lies by the file, else as the project has it. */
  async function follow(from: string, target: string) {
    const { previews } = props;
    if (!previews) return;
    if (isWeb(target)) { await previews.go(target, { picked: true, browser: !localDesktop }).catch(console.error); return; }
    const path = beside(from, target);
    try { await previews.go(path, { picked: true }); }
    catch {
      if (!isAbsolute(target) && await previews.go(target, { picked: true }).catch(() => false)) return;
      await previews.openPicked(path);
    }
  }
  createEffect(() => ({ count: loads(), diff: kind() === "diff" }), ({ count, diff }, previous) => {
    if (diff && count && count !== previous?.count) props.timeline.refresh();
  });

  return <div class={css.body}>
    <Show when={plugin()} keyed>{key =>
      <PluginView name={key.slice(key.indexOf("/") + 1)} session={shownSessionId()} workspace={shownWorkspaceId()} active={props.running}
        onOpen={name => { if (props.id) navigate(props.id, { kind: "plugin", name }); }} />}
    </Show>
    <Show when={kind() === "diff"}><DiffTimeline timeline={props.timeline} shown={props.shown} /></Show>
    <Show when={file()} keyed>{source => <SourceView path={source.path} initialSource={source} onOpen={target => void follow(source.path, target)} />}</Show>
    <Show when={kind() === "folder"}>
      <Folder id={props.id} loads={loads()} previews={props.previews} onAddWorkspace={props.onAddWorkspace} />
    </Show>
    <Show when={kind() === "web" && props.id} keyed>{id =>
      <WebView id={id} url={web()?.url ?? ""} title={titleOf(web())} shown={props.shown} />}
    </Show>
    <Show when={none()}>{lost =>
      <div class={css.blank}>
        <FileX class={css.noneIcon} aria-hidden="true" />
        <strong>{titleOf(lost())}</strong>
        <span>{FILE_ERROR_REASON[lost().reason] ?? "파일을 읽을 수 없습니다."}</span>
      </div>}
    </Show>
  </div>;
}

function Folder(props: {
  id: string;
  loads: number;
  previews: SessionPreviews | null;
  onAddWorkspace?: (path: string, name: string) => void;
}) {
  const page = createFolderPage(true);
  const path = createMemo(() => { const v = viewOf(props.id)?.view; return v?.kind === "folder" ? v.path : null; }, { name: "Folder.path" });

  // Follow workspace switches like RT Diff: restore that workspace's last browsed folder or its root.
  createEffect(
    () => ({ wsId: shownWorkspaceId(), root: shownFolder() }),
    ({ wsId, root }, prev) => {
      if (!prev || prev.wsId === wsId) return;
      const saved = workspaceFolderPath(wsId);
      const next = saved !== undefined ? saved : root;
      replace(props.id, { kind: "folder", path: next });
    },
  );

  createEffect(() => [path(), props.loads] as const, ([at]) => { void page.browse(at); });

  function onNavigate(next: string | null) {
    setWorkspaceFolderPath(shownWorkspaceId(), next);
    navigate(props.id, { kind: "folder", path: next });
  }

  function openFile(file: string) {
    const ctx = activeOverlayContext();
    if (ctx && fileOpenTarget(ctx) === "main") {
      openChatFileOverlay(file);
      if (window.matchMedia(responsive.compact).matches) props.previews?.hide();
      return;
    }
    void props.previews?.openPicked(file);
  }
  return <FolderView folder={page} path={path()}
    workspaceId={shownWorkspaceId()}
    reloadSeq={props.loads}
    onNavigate={onNavigate}
    onOpenFile={openFile}
    onAddWorkspace={props.onAddWorkspace} />;
}
