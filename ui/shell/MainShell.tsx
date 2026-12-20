import { createEffect, createMemo, createSignal, For, onSettled, Show } from "solid-js";
import { Git } from "../screens/git/Git";
import { openRemote } from "../screens/remoteAccess/openRemote";
import { openSettings } from "../screens/settings/openSettings";
import { SkillBake } from "../screens/skillBake/SkillBake";
import { fileSession, startFileSession } from "../screens/skillBake/state/fileSession";
import { work as w } from "../screens/skillBake/state/workspaceStore";
import { AgentSession } from "../screens/session/AgentSession";
import { Session } from "../screens/session/Session";
import { SessionDrawer } from "../screens/session/preview/PreviewSplit";
import { importDocuments, watchDropZone } from "../services/external";
import { can, currentStatus, watchRecord } from "../services/host";
import { watchQuit } from "../services/native";
import { subscribe } from "../services/window";
import { closeAgent, deleteAgent } from "../services/agents";
import { close as closeTerminal } from "../services/terminal";
import { loadLayout, saveLayout, type Layout } from "../services/workspaces";
import { ContextMenu } from "../shared/components/ContextMenu";
import { Dialog } from "../shared/components/Dialog";
import { Firewall } from "../shared/components/Firewall";
import { FolderPicker } from "../shared/components/FolderPicker";
import { NoticeSlot } from "../shared/components/NoticeSlot";
import { Tooltip } from "../shared/components/Tooltip";
import { postNotice } from "../shared/interactions/notices";
import { followHorizontalDrag, settlesOpen, type HorizontalPull } from "../shared/interactions/horizontalPull";
import { setting } from "../shared/state/settings";
import { startUserActivity } from "../shared/state/userActivity";
import { responsive } from "../shared/tokens/responsive";
import Menu from "@lucide/solid/icons/text-align-start";
import Settings from "@lucide/solid/icons/settings";
import Smartphone from "@lucide/solid/icons/smartphone";
import { StatusBar } from "./footer/StatusBar";
import { offerInstall } from "./install/offerInstall";
import * as css from "./MainShell.css";
import { ScreenNav, type Screen } from "./nav/ScreenNav";
import { Sidebar } from "./sidebar/Sidebar";
import * as tabs from "./sidebar/workspaces";
import { TitleBar } from "./titleBar/TitleBar";

/** Shown when workspaces.json cannot be read; nothing is saved then (the host owns the real starter). */
const PREVIEW_LAYOUT: Layout = {
  workspaces: [{ id: "w1", name: "작업 1", folder: null, collapsed: false, tabs: [{ id: "t1", name: "에이전트 1", kind: "agent" }], active: "t1" }],
  active: "w1",
};

export function MainShell() {
  const [screen, setScreen] = createSignal<Screen>("session");
  const compact = window.matchMedia(responsive.compact);
  const [mobile, setMobile] = createSignal(compact.matches);
  const [drawer, setDrawer] = createSignal(false);
  const dismiss = () => setDrawer(() => false);
  // The page behind goes inert once the drawer has slid open, and wakes once it has slid shut: flipping
  // `inert` restyles the whole page, so it never lands in the frame a slide starts. Its focus leaves at once,
  // as inert would take it (on a phone the keyboard goes down with the slide, not after it).
  const [behind, setBehind] = createSignal(false);
  let page!: HTMLDivElement;
  createEffect(drawer, open => {
    if (open && document.activeElement instanceof HTMLElement && page.contains(document.activeElement)) document.activeElement.blur();
    let current = true;
    const slides = document.getElementById("workspace-list")?.getAnimations() ?? [];
    void Promise.allSettled(slides.map(slide => slide.finished)).then(() => { if (current) setBehind(() => open); });
    return () => { current = false; };
  });

  // A finger holds the drawer, out of the chat page or back from the open drawer; `--pull` is how far, 0–1 of its width.
  // It is written on the two things that move, never on a box above the page: a custom property inherits, so on an
  // ancestor every move would restyle the whole conversation.
  const [pulling, setPulling] = createSignal(false);
  let shade: HTMLDivElement | undefined;
  let moving: HTMLElement[] = [];
  let drawerWidth = 0, pullStart = 0, pulled = 0;
  const pullDrawer: HorizontalPull = {
    move(offset) {
      if (!pulling()) {
        const list = document.getElementById("workspace-list");
        drawerWidth = list?.offsetWidth || window.innerWidth;
        pullStart = drawer() ? 1 : 0;
        setPulling(() => true);
        moving = list ? [list] : [];
      }
      pulled = Math.min(1, Math.max(0, pullStart + offset / drawerWidth));
      for (const el of shade ? [...moving, shade] : moving) el.style.setProperty("--pull", String(pulled));
    },
    release(speed) {
      if (!pulling()) return;
      setPulling(() => false);
      setDrawer(() => settlesOpen(pulled, speed));
    },
  };

  // The closing drag starts on the shade or on blank drawer space; controls and rows with their own gestures keep the touch.
  let closeDrag: ReturnType<typeof followHorizontalDrag> | undefined;
  function beginCloseDrag(e: TouchEvent) {
    closeDrag?.end(e);
    const blank = !(e.target as Element).closest("button,input,textarea,[data-gesture]");
    closeDrag = drawer() && mobile() && blank && e.touches.length === 1 ? followHorizontalDrag(e, -1, pullDrawer) : undefined;
  }

  onSettled(() => {
    const resize = () => {
      setMobile(() => compact.matches);
      dismiss();
    };
    compact.addEventListener("change", resize);
    return () => compact.removeEventListener("change", resize);
  });

  // Sidebar layout. `latest` is the same value outside signals, so edits chain without reading back (UI 4-2).
  const [layout, setLayout] = createSignal<Layout | null>(null);
  let latest: Layout | null = null;
  // Tabs shown in this run: a restored tab starts its shell, or brings its agent session back, when first opened.
  const [opened, setOpened] = createSignal<string[]>([]);
  const picked = createMemo(() => { const l = layout(); return l ? tabs.current(l) : null; }, { name: "MainShell.picked" });
  // Memos, not plain reads of `picked`: the layout changes with every rename or fold, and every effect fed from it
  // re-runs on each change, equal or not (an active tab would take the focus back each time).
  const shownTab = createMemo(() => picked()?.tab?.id ?? null, { name: "MainShell.shownTab" });

  // Sidebar dots by tab; `dots` is the same value outside signals (UI 4-2).
  const [activity, setActivity] = createSignal<Record<string, tabs.TabActivity>>({});
  let dots: Record<string, tabs.TabActivity> = {};
  function setDots(next: Record<string, tabs.TabActivity>) { dots = next; setActivity(() => next); }
  function dot(tab: string, state: tabs.TabActivity | undefined) {
    if (dots[tab] === state) return;
    const next = { ...dots };
    if (state) next[tab] = state; else delete next[tab];
    setDots(next);
  }
  function report(tab: string, state: "busy" | "choice" | null) {
    const shown = screen() === "session" && tab === (latest && tabs.current(latest)?.tab?.id);
    dot(tab, tabs.nextActivity(dots[tab], state, shown));
  }

  const [answeredAt, setAnsweredAt] = createSignal<Record<string, number>>({});
  let answeredMap: Record<string, number> = {};
  function noteAnswered(tab: string, at: number | null) {
    if ((answeredMap[tab] ?? null) === at) return;
    const next = { ...answeredMap };
    if (at != null) next[tab] = at; else delete next[tab];
    answeredMap = next;
    setAnsweredAt(() => next);
  }

  let revision: number | undefined;
  let committed: Layout | null = null;
  let writing = false, reading = false, invalid = false;
  let queued: Layout | null = null;
  let disposed = false;

  function show(next: Layout, removed: string[]) {
    latest = next;
    setLayout(() => next);
    const tab = tabs.current(next)?.tab?.id;
    for (const id of removed) {
      dot(id, undefined);
      noteAnswered(id, null);
    }
    if (tab && dots[tab] === "done") dot(tab, undefined);
    setOpened(list => {
      const kept = list.filter(id => !removed.includes(id));
      return tab && !kept.includes(tab) ? [...kept, tab] : kept;
    });
  }

  function reportFailure(error: unknown) {
    if (error === "OFFLINE" || currentStatus().link !== "open") return;
    const summary = error === "STALE" ? "다른 기기가 먼저 변경해 최신 워크스페이스를 다시 불러옵니다."
      : error === "DENIED" ? "워크스페이스를 변경하려면 완전 권한이 필요합니다."
      : error === "BUSY" ? "PC가 사용 중입니다. 잠시 후 다시 시도하세요."
      : "워크스페이스를 읽거나 저장할 수 없습니다.";
    postNotice({ slot: "global", id: "workspace", tone: error === "STALE" ? "info" : "error", summary });
  }

  async function refresh(version?: number) {
    if (disposed || (version !== undefined && version === revision)) return;
    if (writing || reading) { invalid = true; return; }
    reading = true;
    try {
      const [next, data] = await loadLayout();
      if (disposed || writing || (revision !== undefined && next <= revision)) return;
      committed = data;
      revision = next;
      show(data, latest ? tabs.removedTabs(latest, data) : []);
    } catch (error) {
      reportFailure(error);
      if (!latest) show(PREVIEW_LAYOUT, []);
    } finally {
      reading = false;
      if (invalid && !writing) { invalid = false; void refresh(); }
    }
  }

  // Tabs marked for full ACP session deletion when flushed.
  const pendingDeletes = new Set<string>();

  // At most one in-flight write and one replacement snapshot.
  async function flush() {
    if (writing) return;
    writing = true;
    try {
      while (queued && revision !== undefined && !disposed) {
        const next: Layout = queued;
        queued = null;
        revision = await saveLayout(next, revision);
        if (committed) for (const id of tabs.removedTabs(committed, next)) {
          const isTerminal = tabs.kindOf(tabs.tabOf(committed, id)) === "terminal";
          const remove = isTerminal ? closeTerminal : pendingDeletes.delete(id) ? deleteAgent : closeAgent;
          void remove(id).catch(reportFailure);
        }
        committed = next;
      }
    } catch (error) {
      queued = null;
      if (committed && latest) show(committed, tabs.removedTabs(latest, committed));
      reportFailure(error);
      invalid = true;
    } finally {
      writing = false;
      if (invalid) { invalid = false; void refresh(); }
    }
  }

  function change(op: (layout: Layout) => Layout, options?: { deleteSessions?: boolean }) {
    if (!latest) return;
    const next = op(latest);
    if (next === latest) return;
    const removed = tabs.removedTabs(latest, next);
    if (options?.deleteSessions) {
      for (const id of removed) pendingDeletes.add(id);
    }
    show(next, removed);
    if (!can("manage") || revision === undefined) return;
    queued = next;
    void flush();
  }

  function newTab(workspace: string) {
    const id = tabs.newId();
    change(l => tabs.addTab(l, workspace, id));
    return id;
  }

  function openTab(tab: string, keepDrawer = false) {
    if (!keepDrawer) dismiss();
    change(l => tabs.selectTab(l, tab));
    if (dots[tab] === "done") dot(tab, undefined);
    setScreen(() => "session");
  }

  /** A project folder picked in a terminal's start screen: a new workspace on it, its first tab shown. */
  function openProject(path: string, name: string) {
    if (latest && latest.workspaces.length >= tabs.MAX_WORKSPACES) {
      postNotice({
        slot: "global",
        id: "limit",
        tone: "warn",
        summary: `워크스페이스는 최대 ${tabs.MAX_WORKSPACES}개까지 열 수 있어요.`,
        detail: "사용하지 않는 워크스페이스를 정리한 뒤 다시 시도하세요.",
      });
      return;
    }
    const tab = tabs.newId();
    change(l => tabs.addWorkspace(l, tabs.newId(), tab, { path, name }));
    openTab(tab);
  }

  /** A tab's folder: where its shell starts or its agent works. */
  const folderOf = (tab: string) => { const l = layout(); return (l && tabs.ownerOf(l, tab)?.folder) ?? null; };
  /** A worker belongs to its parent's group; a top-level agent tab is a group's root. */
  const groupOf = (tab: string) => { const l = layout(); return (l && tabs.tabOf(l, tab)?.parent) || tab; };
  const kindOf = (tab: string) => { const l = layout(); return tabs.kindOf(l ? tabs.tabOf(l, tab) : undefined); };

  // Commands a new terminal tab types once its shell is ready (an agent adapter's install).
  const [commands, setCommands] = createSignal<Record<string, string>>({});
  /** Runs `command` in a new terminal tab beside `tab`, in the same workspace, and shows it. */
  function runInTerminal(tab: string, command: string) {
    const workspace = latest && tabs.ownerOf(latest, tab);
    if (!workspace) return;
    if (workspace.tabs.length >= tabs.MAX_TABS) {
      postNotice({
        slot: "global",
        id: "limit",
        tone: "warn",
        summary: `탭은 워크스페이스당 최대 ${tabs.MAX_TABS}개까지 열 수 있어요.`,
        detail: "다른 탭을 닫은 뒤 터미널을 다시 열어 주세요.",
      });
      return;
    }
    const id = tabs.newId();
    setCommands(all => ({ ...all, [id]: command }));
    change(l => tabs.addTab(l, workspace.id, id, undefined, "terminal"));
    openTab(id);
  }

  onSettled(() => {
    const stop = watchRecord("workspaces-changed", refresh);
    return () => { disposed = true; stop(); };
  });

  const editing = () => screen() === "bake";
  startFileSession();
  onSettled(() => subscribe(() => watchQuit(() => void fileSession.exitWindow()), () => fileSession.fail("IPC")));
  onSettled(() => startUserActivity());
  onSettled(() => offerInstall());

  function failed() {
    postNotice({
      slot: "global",
      id: "import",
      tone: "error",
      summary: "문서를 가져올 수 없습니다.",
      detail: "UTF-8 문서를 확인하세요. 한 번에 최대 32개, 합계 2 MiB까지 가능합니다.",
    });
  }

  function receive(files: [string, string][]) {
    if (w.state.opening) return;
    if (!files.length) return;
    w.importDocuments(files);
    setScreen(() => "bake");
    postNotice({
      slot: "global",
      id: "import",
      tone: "info",
      summary: `${files.length}개 문서를 추가했습니다.`,
      detail: "같은 이름은 번호로 구분합니다.",
    });
  }

  let terminalBox!: HTMLDivElement;
  // Drops on the visible terminal type paths there (Terminal handles them); elsewhere they import documents.
  onSettled(() => watchDropZone({
    over() {},
    leave() {},
    async drop(paths, point) {
      if (!paths.some(path => /\.(md|ya?ml)$/i.test(path))) return;
      const hit = document.elementFromPoint(point.x, point.y);
      if (screen() === "session" && hit && terminalBox.contains(hit)) return;
      const generation = w.state.generation;
      try {
        const files = await importDocuments(paths);
        if (generation === w.state.generation) receive(files);
      } catch { failed(); }
    },
  }, failed));

  async function importFiles(files: File[]) {
    const docs = files.filter(f => /\.(md|ya?ml)$/i.test(f.name));
    if (files.length > 32 || docs.reduce((sum, f) => sum + f.size, 0) > 2097152) return failed();
    const generation = w.state.generation;
    try {
      const data = await Promise.all(docs.map(async (f): Promise<[string, string]> =>
        [f.name, new TextDecoder("utf-8", { fatal: true, ignoreBOM: true }).decode(await f.arrayBuffer())]));
      if (generation === w.state.generation) receive(data);
    } catch { failed(); }
  }

  // The text-size step sits on the root with the theme, so dialogs and portals outside this tree follow it too.
  createEffect(() => setting("appearance.textSize"), level => {
    document.documentElement.dataset.textSize = String(level);
  });

  return <div class={css.layout} onKeyDown={e => {
    if (drawer() && e.key === "Escape" && !e.defaultPrevented && !(e.target as Element).closest("dialog,input,[role=menu]")) {
      e.preventDefault();
      dismiss();
    }
  }}
    data-contrast={setting("appearance.highContrast") ? "yes" : undefined}
    data-reduce={setting("appearance.reduceMotion") ? "yes" : undefined}
    onDragOver={e => e.preventDefault()}
    onDrop={e => {
      e.preventDefault();
      if (can("manage") && e.dataTransfer) void importFiles(Array.from(e.dataTransfer.files));
    }}>
    <Show when={!mobile()}>
      <TitleBar
        nav={<ScreenNav screen={screen()} select={value => setScreen(() => value)} />}
        openSettings={openSettings}
        openRemote={openRemote}
      />
    </Show>
    <div class={css.panes} data-drawer={drawer() ? "open" : undefined} data-pull={pulling() ? "" : undefined}
      onTouchStart={beginCloseDrag} onTouchMove={e => closeDrag?.move(e)} onTouchEnd={e => closeDrag?.end(e)} onTouchCancel={e => closeDrag?.end(e)}>
      <Show when={mobile() && !drawer()}>
        <button type="button" class={css.drawerTrigger} aria-label="워크스페이스" aria-expanded="false"
          data-inset={screen() === "git" ? "" : undefined}
          aria-controls="workspace-list" onClick={() => setDrawer(() => true)}><Menu /></button>
      </Show>
      <Show when={drawer() || pulling()}><div ref={el => { shade = el; el.style.setProperty("--pull", String(pulled)); }} class={css.shade} onClick={dismiss} /></Show>
      <Show when={layout()}>{current =>
        <Firewall label="워크스페이스"><Sidebar layout={current()} change={change} openTab={openTab}
          dismissDrawer={mobile() ? dismiss : undefined}
          headerNav={mobile() ? <ScreenNav screen={screen()} variant="compact" select={value => setScreen(() => value)} /> : undefined}
          footer={mobile() ? <>
            <Show when={currentStatus().principal.kind === "local"}>
              <button type="button" aria-label="원격 접근" data-tip="원격 접근" onClick={() => { dismiss(); openRemote(); }}><Smartphone /></button>
            </Show>
            <button type="button" aria-label="설정" data-tip="설정" onClick={() => { dismiss(); openSettings(); }}><Settings /></button>
          </> : undefined}
          activity={activity()} answeredAt={answeredAt()} setError={text => postNotice({ slot: "global", id: "sidebar", tone: "error", summary: text })} /></Firewall>}
      </Show>
      <div ref={page} inert={behind()} class={css.scroll}>
        <div ref={terminalBox} hidden={screen() !== "session"} class={css.sessionPane}>
          <SessionDrawer value={pullDrawer}><For each={opened()}>{tab => {
            const folder = createMemo(() => folderOf(tab));
            const group = createMemo(() => groupOf(tab));
            const active = createMemo(() => screen() === "session" && tab === shownTab());
            return <div hidden={tab !== shownTab()} class={css.tabPane}>
              <Show when={kindOf(tab) === "terminal"} fallback={
                <Firewall label="에이전트"><AgentSession tab={tab} directory={folder()} active={active()}
                  presetKey={w.presetKey} group={group()} compact={mobile()}
                  onActivity={state => report(tab, state)} onAnswered={at => noteAnswered(tab, at)} onInstall={command => runInTerminal(tab, command)}
                  openProject={openProject} /></Firewall>}>
                <Firewall label="터미널"><Session tab={tab} directory={folder()} active={active()}
                  compact={mobile()} onStatus={() => {}} openProject={openProject}
                  command={commands()[tab] ?? null}
                  onCommandSent={() => setCommands(all => { const { [tab]: _, ...rest } = all; return rest; })} /></Firewall>
              </Show>
            </div>;
          }}
          </For></SessionDrawer>
          <Show when={layout() && !shownTab()}>
            <div class={css.noTab}>
              <p>{picked()?.workspace.name}에 열린 탭이 없어요.</p>
              <button disabled={!can("manage")} onClick={() => { const ws = picked()?.workspace; if (ws) openTab(newTab(ws.id)); }}>＋ 새 에이전트</button>
            </div>
          </Show>
        </div>
        <div hidden={screen() !== "git"} class={css.sessionPane}>
          <Firewall label="Git"><Git active={screen() === "git"} folder={picked()?.workspace.folder ?? null} /></Firewall>
        </div>
        <Show when={editing()}>
          <SkillBake />
        </Show>
      </div>
    </div>
    <Firewall label="사용량"><StatusBar /></Firewall>
    <NoticeSlot slot="global" />
    <Firewall label="다이얼로그"><Dialog /></Firewall>
    <FolderPicker />
    <Tooltip />
    <ContextMenu />
  </div>;
}
