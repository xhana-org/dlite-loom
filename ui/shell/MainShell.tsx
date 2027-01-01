import { beforePageExit } from "../shared/state/pageExit";
import { createEffect, createMemo, createSignal, lazy, onSettled, Show } from "solid-js";
import type { JSX } from "@solidjs/web";
import { Git } from "../screens/git/Git";
import { openRemote } from "../screens/remoteAccess/openRemote";
import { PairingRequestDialog } from "../screens/remoteAccess/PairingRequestDialog";
import { openSettings } from "../screens/settings/openSettings";
import { RelayTargetPicker } from "../screens/settings/RelayTargetPicker";
import { ReportSheet } from "../screens/feedback/ReportSheet";
import { fileSession, startFileSession } from "../screens/skillBake/state/fileSession";
import { work as w } from "../screens/skillBake/state/workspaceStore";
import { AgentSession } from "../screens/session/AgentSession";
import { Session } from "../screens/session/Session";
import { PinHandle } from "../screens/session/preview/PinHandle";
import { SessionStage } from "../screens/session/SessionStage";
import { headerInset } from "../screens/session/state/stageInsets";
import { keepPinsFor, moveFolders } from "../screens/session/state/views";
import { watchDropZone } from "../services/external";
import { activeHost, can, currentStatus, hostStatus, watchRecord } from "../services/host";
import { desktop, watchQuit } from "../services/native";
import { subscribe } from "../services/window";
import { AgentTabs, createAgentTabs, pruneReloadDrafts } from "../shared/state/agentTabs";
import { TerminalTabs, createTerminalTabs } from "../shared/state/terminalTabs";
import { bindShownWorkspace, presetOf, startPresets } from "../shared/state/presets";
import { followPins } from "../shared/state/pins";
import { followUsage, openUsage } from "../shared/state/usage";
import { setAppWindows } from "../shared/state/appWindows";
import { sendPrompt, startAgent } from "../services/agents";
import { loadLayout, saveLayout, type Layout } from "../services/workspaces";
import { ContextMenu } from "../shared/components/ContextMenu";
import { Firewall } from "../shared/components/Firewall";
import { FileIconPicker } from "../shared/components/FileIconPicker";
import { FolderPicker } from "../shared/components/FolderPicker";
import { NoticeSlot } from "../shared/components/NoticeSlot";
import { Tooltip } from "../shared/components/Tooltip";
import { closeMenu, openedMenu } from "../shared/interactions/contextMenu";
import { clearNotice, postNotice } from "../shared/interactions/notices";
import { installed } from "../shared/platform/installed";
import { watchMobileBack } from "./nav/mobileBack";
import { registerPullRefresh } from "../shared/interactions/pullRefresh";
import { watchTextSelection } from "../shared/interactions/textSelection";
import { shellNotices } from "./notices";
import { createSidebarDrawer } from "./sidebar/sidebarDrawer";
import { offstage } from "../shared/interactions/offstage";
import { setting } from "../shared/state/settings";
import { startUserActivity } from "../shared/state/userActivity";
import { setAddingHost } from "../shared/state/hostNavigation";
import { appUpdate, followAppUpdate } from "../shared/state/appUpdate";
import { responsive } from "../shared/tokens/responsive";
import Menu from "@lucide/solid/icons/text-align-start";
import PanelTopOpen from "@lucide/solid/icons/panel-top-open";
import Settings from "@lucide/solid/icons/settings";
import Smartphone from "@lucide/solid/icons/smartphone";
import { StatusBar } from "./footer/StatusBar";
import { offerXhanaRule } from "./xhanaRule/offerXhanaRule";
import * as css from "./MainShell.css";
import { ScreenNav, type Screen } from "./nav/ScreenNav";
import { ScreenPager } from "./nav/ScreenPager";
import { Sidebar } from "./sidebar/Sidebar";
import * as tabs from "./sidebar/workspaces";
import { TitleBar } from "./titleBar/TitleBar";
import { setTerminalRunner, type TerminalRun } from "../shared/state/terminalRun";
import { ensureRegistry, registry } from "../shared/state/agentRegistry";
import { BUILTIN, setBuiltinRunner } from "../shared/state/builtinRole";

const SkillBake = lazy(() => import("../screens/skillBake/SkillBake"), { export: "SkillBake" });

const SIDEBAR_COLLAPSED_KEY = "loom.sidebarCollapsed";
function readSidebarCollapsed(): boolean {
  try { return localStorage.getItem(SIDEBAR_COLLAPSED_KEY) === "1"; }
  catch { return false; }
}
function writeSidebarCollapsed(collapsed: boolean) {
  try {
    if (collapsed) localStorage.setItem(SIDEBAR_COLLAPSED_KEY, "1");
    else localStorage.removeItem(SIDEBAR_COLLAPSED_KEY);
  } catch {}
}

/** Shown when workspaces.json cannot be read; nothing is saved then (the host owns the real starter). */
const PREVIEW_LAYOUT: Layout = {
  workspaces: [{ id: "w1", name: "", folder: null, collapsed: false, tabs: [{ id: "t1", kind: "agent" }], active: "t1" }],
  active: "w1",
};

export function MainShell(props: { splash: JSX.Element }) {
  const [screen, setScreen] = createSignal<Screen>("session");
  const compact = window.matchMedia(responsive.compact);
  const [mobile, setMobile] = createSignal(compact.matches);
  const drawerQuery = window.matchMedia(responsive.drawer);
  const [drawerMode, setDrawerMode] = createSignal(drawerQuery.matches);
  const [sidebarCollapsed, setSidebarCollapsed] = createSignal(readSidebarCollapsed());
  function setDesktopSidebarCollapsed(collapsed: boolean) {
    setSidebarCollapsed(() => collapsed);
    writeSidebarCollapsed(collapsed);
  }
  const [layout, setLayout] = createSignal<Layout | null>(null);
  const presetOfTab = (tab: string) => { const l = layout(); return presetOf(l ? tabs.ownerOf(l, tab)?.id : undefined); };
  startPresets();
  followPins();
  followUsage();
  const agents = createAgentTabs(presetOfTab, (tab, now) => {
    report(tab, now.waiting ? "choice" : now.busy ? "busy" : null);
    noteAnswered(tab, now.answered_ms);
  });
  const terminals = createTerminalTabs();
  const drawer = createSidebarDrawer(drawerMode);
  let main!: HTMLDivElement;
  offstage(() => main, drawer.open);
  const { dismiss } = drawer;
  let sessionBack: (() => boolean) | undefined;
  let gitBack: (() => boolean) | undefined;
  // What a plugin opens by name; the names are told in the plugin guide.
  setAppWindows({
    session: () => { setScreen(() => "session"); },
    git: () => { setScreen(() => "git"); },
    skills: () => { setScreen(() => "bake"); },
    usage: openUsage,
    settings: openSettings,
    remote: () => { if (currentStatus().principal.kind === "local") openRemote(); },
  });

  onSettled(() => {
    if (!installed() || !matchMedia(responsive.touch).matches) return;
    return watchMobileBack(() => {
      if (openedMenu()) closeMenu();
      else if (drawer.open()) dismiss();
      else if (screen() === "git" && gitBack?.()) return true;
      else if (screen() !== "session") setScreen(() => "session");
      else return sessionBack?.() ?? false;
      return true;
    }, visible => {
      if (visible) postNotice(shellNotices.exitHint);
      else clearNotice("global", undefined, shellNotices.exitHint.id);
    });
  });

  onSettled(() => {
    const resizeCompact = () => {
      setMobile(() => compact.matches);
    };
    const resizeDrawer = () => {
      setDrawerMode(() => drawerQuery.matches);
      dismiss();
    };
    compact.addEventListener("change", resizeCompact);
    drawerQuery.addEventListener("change", resizeDrawer);
    return () => {
      compact.removeEventListener("change", resizeCompact);
      drawerQuery.removeEventListener("change", resizeDrawer);
    };
  });

  // Sidebar layout. `latest` is the same value outside signals, so edits chain without reading back (UI 4-2).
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
  // A tab on screen has nothing new left to tell.
  createEffect(() => screen() === "session" ? shownTab() : null, tab => {
    if (tab && dots[tab] === "done") dot(tab, undefined);
  });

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
  let dirty = false;
  let disposed = false;

  function show(next: Layout, removed: string[]) {
    const from = latest && tabs.current(latest)?.workspace.id, to = tabs.current(next);
    latest = next;
    agents.sync(next.workspaces.flatMap(ws => ws.tabs.filter(t => tabs.kindOf(t) === "agent").map(t => t.id)));
    terminals.sync(next.workspaces.flatMap(ws => ws.tabs.filter(t => tabs.kindOf(t) === "terminal").map(t => t.id)));
    setLayout(() => next);
    // With the layout, not from an effect on it: the pinned views and the scene must change in one flush (UI 4-7).
    keepPinsFor(next.workspaces);
    if ((from ?? null) !== (to?.workspace.id ?? null)) moveFolders(to?.workspace.id ?? null, to?.tab ? to.workspace.folder : null);
    const tab = to?.tab?.id;
    for (const id of removed) {
      commandDone(id, false);
      dot(id, undefined);
      noteAnswered(id, null);
    }
    setOpened(list => {
      const kept = removed.length ? list.filter(id => !removed.includes(id)) : list;
      return tab && !kept.includes(tab) ? [...kept, tab] : kept;
    });
  }

  function reportFailure(error: unknown) {
    if (error === "OFFLINE" || currentStatus().link !== "open") return;
    postNotice(shellNotices.workspaceFailure(error));
  }

  async function refresh(version?: number) {
    if (disposed || (version !== undefined && version === revision)) return;
    if (writing || reading) { invalid = true; return; }
    reading = true;
    try {
      const [next, data] = await loadLayout();
      if (disposed || writing || (revision !== undefined && next <= revision)) return;
      if (!committed) pruneReloadDrafts(data.workspaces.flatMap(w => w.tabs.map(t => t.id)));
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

  // Keep a closing tab mounted until the host confirms. Other edits still coalesce.
  type Edit = (layout: Layout) => Layout;
  const closing = new Map<string, ReturnType<typeof tabs.planClose>>();

  let pendingWrite: Promise<boolean> = Promise.resolve(true);
  function flush() {
    if (!writing) pendingWrite = saveChanges();
    return pendingWrite;
  }

  onSettled(() => beforePageExit(async () => {
    if (writing && !await pendingWrite) throw "WORKSPACE_SAVE";
  }));

  async function saveChanges() {
    let failed = false;
    writing = true;
    try {
      while (latest && revision !== undefined && !disposed) {
        const close = dirty ? undefined : closing.values().next().value;
        if (!dirty && !close) break;
        dirty = false;
        const before: Layout = latest;
        const next: Layout | null = close ? close.apply(before) : before;
        if (close) closing.delete(close.ids[0]!);
        if (!next) continue;
        try {
          revision = await saveLayout(next, revision, close?.ids ?? [], close?.deleteSessions ?? false);
        } catch (error) {
          invalid = true;
          if (close) { failed = true; continue; }
          closing.clear();
          dirty = false;
          if (committed) show(committed, tabs.removedTabs(latest, committed));
          reportFailure(error);
          return false;
        }
        committed = next;
        if (close) {
          const current = latest === before ? next : close.apply(latest) ?? next;
          show(current, tabs.removedTabs(latest, current));
        }
      }
      return !failed;
    } finally {
      writing = false;
      if (invalid) { invalid = false; void refresh(); }
    }
  }

  function change(op: Edit, options?: { deleteSessions?: boolean }) {
    if (!latest) return;
    const next = op(latest);
    if (next === latest) return;
    const removed = tabs.removedTabs(latest, next);
    if (removed.length) {
      if (!activeHost.canNow("manage") || revision === undefined) return;
      closing.set(removed[0]!, tabs.planClose(op, removed, !!options?.deleteSessions));
    } else {
      show(next, []);
      if (!activeHost.canNow("manage") || revision === undefined) return;
      dirty = true;
    }
    void flush();
  }

  function newTab(workspace: string) {
    const id = tabs.newId();
    change(l => tabs.addTab(l, workspace, id));
    return id;
  }

  function openTab(tab: string, drawerAction: "keep" | "close" = "keep") {
    if (drawerAction === "close") dismiss();
    change(l => tabs.selectTab(l, tab));
    setScreen(() => "session");
  }

  /** A project folder picked in a terminal's start screen: a new workspace on it, its first tab shown. */
  function openProject(path: string, name: string) {
    if (latest && latest.workspaces.length >= tabs.MAX_WORKSPACES) {
      postNotice(shellNotices.workspaceLimit(tabs.MAX_WORKSPACES));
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

  const gitTerminalTab = createMemo(() => {
    const ws = picked()?.workspace;
    return ws?.tabs.find(t => tabs.kindOf(t) === "terminal")?.id ?? null;
  }, { name: "MainShell.gitTerminalTab" });

  function ensureWorkspaceTerminal(): string | null {
    const ws = picked()?.workspace;
    if (!ws) return null;
    const existing = ws.tabs.find(t => tabs.kindOf(t) === "terminal");
    if (existing) return existing.id;
    if (ws.tabs.length >= tabs.MAX_TABS) {
      postNotice(shellNotices.tabLimit(tabs.MAX_TABS));
      return null;
    }
    const id = tabs.newId();
    const prevTab = ws.active;
    change(l => {
      const added = tabs.addTab(l, ws.id, id, undefined, "terminal");
      return prevTab ? tabs.selectTab(added, prevTab) : added;
    });
    return id;
  }

  // Commands new terminal tabs type once their shell is ready, until each is done.
  const [commands, setCommands] = createSignal<Record<string, TerminalRun>>({});
  function commandDone(tab: string, ok: boolean) {
    const run = commands()[tab];
    if (!run) return;
    setCommands(({ [tab]: _, ...rest }) => rest);
    run.done?.(ok);
  }
  setTerminalRunner(run => {
    const { workspace, tab } = picked() ?? {};
    if (!workspace) return null;
    if (workspace.tabs.length >= tabs.MAX_TABS) {
      postNotice(shellNotices.tabLimit(tabs.MAX_TABS));
      return null;
    }
    const id = tabs.newId();
    setCommands(all => ({ ...all, [id]: run }));
    // Behind the tab shown now, its shell started all the same.
    change(l => {
      const added = tabs.addTab(l, workspace.id, id, undefined, "terminal");
      return tab ? tabs.selectTab(added, tab.id) : added;
    });
    setOpened(list => list.includes(id) ? list : [...list, id]);
    return () => openTab(id);
  });

  // One of the app's own roles takes a new tab of the shown workspace, with the shown tab's agent when it has one.
  setBuiltinRunner(async (role, prompt) => {
    const { workspace, tab } = picked() ?? {};
    if (!workspace || workspace.tabs.length >= tabs.MAX_TABS) throw "TABS";
    await ensureRegistry();
    const installed = registry()?.agents.filter(a => a.installed) ?? [];
    const agent = installed.find(a => tab && a.key === agents.provider(tab.id)) ?? installed[0];
    if (!agent) throw "NO_AGENT";
    const id = newTab(workspace.id);
    openTab(id);
    // The host gives it its own folder and mode.
    await startAgent(id, agent.key, null, [], { preset: BUILTIN, role, group: id });
    await sendPrompt(id, { text: prompt, files: [] });
  });

  onSettled(() => {
    const stop = watchRecord("workspaces-changed", refresh);
    const stopPull = registerPullRefresh(() => refresh());
    return () => { disposed = true; stop(); stopPull(); };
  });

  const editing = () => screen() === "bake";
  bindShownWorkspace(createMemo(() => {
    const ws = picked()?.workspace;
    return ws ? { id: ws.id, name: tabs.workspaceName(ws), folder: ws.folder } : null;
  }, { name: "MainShell.shownWorkspace" }));
  startFileSession();
  onSettled(() => subscribe(() => watchQuit(() => void fileSession.exitWindow()), () => fileSession.fail("IPC")));
  onSettled(startUserActivity);
  onSettled(followAppUpdate);
  createEffect(() => appUpdate()?.version, version => {
    if (version) postNotice(shellNotices.updateReady(version, () => { clearNotice("global", undefined, "update"); openSettings("general"); }));
  });
  onSettled(watchTextSelection);
  offerXhanaRule();

  function failed() {
    postNotice(shellNotices.importFailed());
  }

  function receiveDocs(paths: string[]) {
    if (w.state.opening || !paths.length) return;
    w.addDocs(paths, picked()?.workspace?.folder);
    setScreen(() => "bake");
    postNotice(shellNotices.importSuccess(paths.length));
  }

  let terminalBox!: HTMLDivElement;
  let panes!: HTMLDivElement;
  // The drawer button sits on the chat, below a pane pinned above it.
  createEffect(() => screen() === "session" ? headerInset() : "0px", inset => { panes.style.setProperty(css.triggerInset, inset); });
  // Drops on the visible terminal type paths there (Terminal handles them); elsewhere document files add Docs nodes.
  onSettled(() => watchDropZone({
    over() {},
    leave() {},
    drop(paths, point) {
      const docs = paths.filter(path => /\.(md|markdown|txt|ya?ml|toml|jsonc?|csv|xml|ini|conf|rst|adoc|org)$/i.test(path));
      if (!docs.length) return;
      const hit = document.elementFromPoint(point.x, point.y);
      if (screen() === "session" && hit && terminalBox.contains(hit)) return;
      if (activeHost.canNow("manage")) receiveDocs(docs);
    },
  }, failed));

  // The text-size step and color theme sit on the root, so dialogs and portals outside this tree follow them too.
  createEffect(() => setting("appearance.textSize"), level => {
    document.documentElement.dataset.textSize = String(level);
  });
  createEffect(() => setting("appearance.theme"), theme => {
    if (theme === "light") document.documentElement.dataset.theme = "light";
    else delete document.documentElement.dataset.theme;
    return () => { delete document.documentElement.dataset.theme; };
  });

  return <AgentTabs value={agents}><TerminalTabs value={terminals}><div class={css.layout} onKeyDown={drawer.keyDown}
    data-contrast={setting("appearance.highContrast") ? "yes" : undefined}
    data-reduce={setting("appearance.reduceMotion") ? "yes" : undefined}
    onDragOver={e => e.preventDefault()}
    onDrop={e => { e.preventDefault(); }}>
    <div ref={panes} class={css.panes} data-drawer={drawer.open() ? "open" : undefined} data-pull={drawer.pulling() ? "" : undefined}
      data-sidebar={!drawerMode() && sidebarCollapsed() ? "collapsed" : undefined}
      onTouchStart={drawer.begin} onTouchMove={drawer.move} onTouchEnd={drawer.end} onTouchCancel={drawer.end}>
      <div ref={drawer.shadeRef} class={css.shade} onClick={dismiss} />
      <Show when={layout()}>{current =>
        <Firewall label="워크스페이스"><Sidebar screen={screen()} mobile={drawerMode()} drawerOpen={drawer.open()}
          collapsed={!drawerMode() && sidebarCollapsed()} onCollapse={() => setDesktopSidebarCollapsed(true)}
          layout={current()} change={change} openTab={openTab}
          nav={<ScreenNav screen={screen()} select={value => { setScreen(() => value); }} />}
          footer={<>
            <ScreenPager screen={screen()} select={value => { setScreen(() => value); }} />
            <Show when={hostStatus().principal.kind === "local"}>
              <button type="button" aria-label="원격 접근" data-tip="원격 접근" onClick={() => { dismiss(); openRemote(); }}><Smartphone /></button>
            </Show>
            <Show when={!desktop && hostStatus().principal.kind !== "local"}>
              <button type="button" aria-label="신규 기기 연결" data-tip="신규 기기 연결" onClick={() => { dismiss(); setAddingHost(() => true); }}><Smartphone /></button>
            </Show>
            <button type="button" aria-label="설정" data-tip="설정" onClick={() => { dismiss(); openSettings(); }}><Settings /></button>
          </>}
          activity={activity()} answeredAt={answeredAt()} /></Firewall>}
      </Show>
      <div ref={el => { main = el; }} class={css.main}>
        <Show when={desktop}>
          <TitleBar />
        </Show>
        <div class={css.stage}>
          <Show when={drawerMode() && !drawer.open()}>
            <button type="button" class={css.drawerTrigger} aria-label="워크스페이스" aria-expanded="false"
              aria-controls="workspace-list" onClick={drawer.show}><Menu /></button>
          </Show>
          <Show when={!drawerMode()}>
            <button type="button" class={css.sidebarReveal} data-desktop={desktop ? "" : undefined}
              data-visible={sidebarCollapsed() ? "" : undefined}
              aria-label="사이드바 펼치기" data-tip="사이드바 펼치기"
              aria-expanded={sidebarCollapsed() ? "false" : "true"} aria-controls="workspace-list"
              aria-hidden={sidebarCollapsed() ? undefined : "true"}
              tabindex={sidebarCollapsed() ? undefined : -1}
              onClick={() => setDesktopSidebarCollapsed(false)}><PanelTopOpen /></button>
          </Show>
          <div class={css.scroll}>
        <div ref={terminalBox} hidden={screen() !== "session"} class={css.sessionPane} data-drawer-surface="">
          <SessionStage tabs={opened()} shown={shownTab()} workspace={picked()?.workspace.id ?? null} active={screen() === "session"} compact={mobile()}
            bindBack={back => { sessionBack = back; }}
            isTerminal={tab => kindOf(tab) === "terminal"} roleOf={tab => kindOf(tab) === "terminal" ? "terminal" : agents.roleOf(tab)} folderOf={folderOf} onAddWorkspace={openProject}
            empty={<Show when={layout()}>
              <div class={css.noTab}>
                <p>{picked() && tabs.workspaceName(picked()!.workspace)}에 열린 탭이 없어요.</p>
                <button disabled={!can("manage")} onClick={() => { const ws = picked()?.workspace; if (ws) openTab(newTab(ws.id)); }}>＋ 새 에이전트</button>
              </div>
            </Show>}>
            {(tab, previews) => {
              const folder = createMemo(() => folderOf(tab));
              const group = createMemo(() => groupOf(tab));
              const active = createMemo(() => screen() === "session" && tab === shownTab());
              return <Show when={kindOf(tab) === "terminal"} fallback={
                <Firewall label="에이전트"><AgentSession tab={tab} directory={folder()} active={active()}
                  presetKey={() => presetOfTab(tab)} group={group()} compact={mobile()} previews={previews}
                  openProject={openProject} /></Firewall>}>
                <Firewall label="터미널"><Session tab={tab} directory={folder()} active={active()}
                  compact={mobile()} previews={previews}
                  command={commands()[tab]?.command ?? null}
                  account={commands()[tab]?.account ?? null}
                  env={commands()[tab]?.env}
                  onCommandDone={ok => commandDone(tab, ok)}
                  onUnseen={() => dot(tab, "done")} /></Firewall>
              </Show>;
            }}
          </SessionStage>
        </div>
        <div hidden={screen() !== "git"} class={css.sessionPane} data-drawer-surface="">
          <Firewall label="Git"><Git active={screen() === "git"} workspaceId={picked()?.workspace.id ?? null}
            folder={picked()?.workspace.folder ?? null} terminalTab={gitTerminalTab()}
            ensureTerminal={ensureWorkspaceTerminal}
            compact={mobile()} bindBack={back => { gitBack = back; }} /></Firewall>
        </div>
        <Show when={editing()}>
          <Firewall label="스킬" loading={props.splash}><SkillBake /></Firewall>
        </Show>
          </div>
        </div>
        <Firewall label="하단바"><StatusBar /></Firewall>
      </div>
    </div>
    <PinHandle />
    <NoticeSlot slot="global" />
    <Show when={hostStatus().principal.kind === "local"}>
      <Firewall label="기기 등록 요청"><PairingRequestDialog /></Firewall>
    </Show>
    <Firewall label="릴레이 대상"><RelayTargetPicker /></Firewall>
    <Firewall label="버그·개선 제보"><ReportSheet /></Firewall>
    <FolderPicker />
    <FileIconPicker />
    <Tooltip />
    <ContextMenu />
  </div></TerminalTabs></AgentTabs>;
}
