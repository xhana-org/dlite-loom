import type { ContextMenuEntry } from "../contextMenu";
import {
  CHAT_FOLD_ITEM_SPECS,
  FILE_ITEM_SPECS,
  FOLDER_EMPTY_SPECS,
  FOOTER_ITEM_SPECS,
  FOLDER_ITEM_SPECS,
  GIT_COMMIT_ITEM_SPECS,
  GRAPH_CANVAS_ITEM_SPECS,
  PRESET_LIST_ITEM_SPECS,
  PRESET_USE_ITEM_SPECS,
  PRESET_ITEM_SPECS,
  GRAPH_EDGE_ITEM_SPECS,
  GRAPH_NODE_ITEM_SPECS,
  HOST_ITEM_SPECS,
  LAUNCHER_EMPTY_SPECS,
  LAUNCHER_ITEM_SPECS,
  SIDEBAR_ITEM_SPECS,
  TAB_ITEM_SPECS,
  TERMINAL_ITEM_SPECS,
  PIN_ITEM_SPECS,
  VIEW_ITEM_SPECS,
  WORKSPACE_ITEM_SPECS,
  type ChatFoldMenuContext,
  type ChatFoldMenuItemId,
  type FileItemMenuContext,
  type FileItemMenuItemId,
  type FolderEmptyMenuContext,
  type FolderEmptyMenuItemId,
  type FolderItemMenuContext,
  type FolderItemMenuItemId,
  type FooterMenuContext,
  type FooterMenuItemId,
  type GitCommitMenuContext,
  type GitCommitMenuItemId,
  type GraphCanvasMenuContext,
  type GraphCanvasMenuItemId,
  type GraphEdgeMenuContext,
  type GraphEdgeMenuItemId,
  type GraphNodeMenuContext,
  type GraphNodeMenuItemId,
  type HostMenuContext,
  type HostMenuItemId,
  type LauncherEmptyMenuContext,
  type LauncherEmptyMenuItemId,
  type LauncherItemMenuContext,
  type LauncherItemMenuItemId,
  type PresetListContext,
  type PresetListItemId,
  type PresetUseContext,
  type PresetUseItemId,
  type PresetMenuContext,
  type PresetMenuItemId,
  type SidebarMenuContext,
  type SidebarMenuItemId,
  type TabMenuContext,
  type TabMenuItemId,
  type TerminalMenuContext,
  type PinMenuContext,
  type PinMenuItemId,
  type TerminalMenuItemId,
  type ViewMenuContext,
  type ViewMenuItemId,
  type WorkspaceMenuContext,
  type WorkspaceMenuItemId,
} from "./items.ts";

export { GRAPH_KEYS } from "./items.ts";
export type { ChatFoldSettingKey, FileBrowserMenuHandlers, GitCommitMenuHandlers, GraphMenuHandlers, HostMenuHandlers, PresetMenuHandlers, SidebarMenuHandlers } from "./items.ts";

// 조립부 — 앱 전역의 우클릭 목록은 전부 여기 있다(흩지 않는다). 항목 정의는 items.ts,
// 메뉴를 그리고 닫는 기계장치는 ../contextMenu.ts와 contextMenu/ContextMenu.tsx.
//
// 여는 자리(호출부)는 아래 build*Menu 하나를 부르고 결과를 openMenu에 넘길 뿐이다. 목록이
// 비면 openMenu가 아무것도 띄우지 않는다. 메뉴가 없는 자리의 웹뷰 기본 메뉴는
// shell/main.tsx가 막는다(입력칸·개발 빌드 제외).

/** 뜨는 순서대로 나열한 항목 id. '|'는 구분선. */
export type Blueprint<Id extends string> = readonly (Id | "|")[];

// ── 상황별 메뉴 ────────────────────────────────────────────────────────────────
// 목록에 있어도 사전이 null을 내면 그 자리에서 빠진다. 조건부 항목은 조건을 주석에 적는다.

/** 그래프 노드 카드(스택에 쌓인 카드 포함). 오른쪽 버튼을 누른 채 끌면 연결이고, 움직이지
 * 않고 떼면 이 메뉴다(Graph end) — 그래서 메뉴는 버튼을 뗄 때 뜬다. 터치는 길게 누르기. */
const GRAPH_NODE_MENU: Blueprint<GraphNodeMenuItemId> = ["edit", "export-node", "|", "delete"];

/** 그래프 연결선(화살표). 끝 손잡이 끌기(재연결·해제)는 메뉴와 겹치지 않는다. */
const GRAPH_EDGE_MENU: Blueprint<GraphEdgeMenuItemId> = ["delete-edge"];

/** 그래프 빈 곳 — 오른쪽 끌기는 화면 이동이고, 움직이지 않고 떼면 이 메뉴다.
 * 조건부: add(추가할 종류 목록이 비면 빠짐). */
// prettier-ignore
const GRAPH_CANVAS_MENU: Blueprint<GraphCanvasMenuItemId> = ["add", "|", "select-all", "|", "fit", "zoom-in", "zoom-out"];

/** 터미널 화면 출력 위. 입력칸 위에서는 열지 않는다(네이티브 잘라내기·붙여넣기).
 * 조건부: copy-text(고른 글자가 있을 때만). */
const TERMINAL_MENU: Blueprint<TerminalMenuItemId> = ["copy-text", "select-all-text"];

/** 채팅 피드의 생각·도구 항목 위 — 해당 항목의 기본 접기/펼치기 설정을 즉시 바꾼다. */
const CHAT_FOLD_MENU: Blueprint<ChatFoldMenuItemId> = [
  "chat.foldThought",
  "chat.foldRead",
  "chat.foldSearch",
  "chat.foldEdit",
  "chat.foldExecute",
  "chat.foldOther",
];

/** 사이드바 빈 곳(워크스페이스 목록 아래·제목줄). 조건부: 둘 다 한도에 닿으면 빠짐. */
const SIDEBAR_MENU: Blueprint<SidebarMenuItemId> = ["add-workspace-folder", "add-workspace-blank"];

/** 사이드바 기기 이름 버튼 우클릭. 조건부: reset-host-alias(별명이 있을 때만). */
const HOST_MENU: Blueprint<HostMenuItemId> = ["rename-host", "reset-host-alias"];

const WORKSPACE_MENU: Blueprint<WorkspaceMenuItemId> = ["close-workspace"];

const TAB_MENU: Blueprint<TabMenuItemId> = ["close-tab", "delete-tab", "copy-id"];

/** 미리보기 탭 우클릭·길게 누르기, 고정 패널의 상단바 ⋯. 조건부: pin-*(이미 고정됐거나 고정할 수 없으면 빠짐),
 * unpin(고정된 것만). */
const VIEW_MENU: Blueprint<ViewMenuItemId> = ["pin-header", "pin-composer", "pin-sidebar_right", "pin-footer", "|", "unpin", "close-view"];

/** 앱 하단바 우클릭·길게 누르기. */
const FOOTER_MENU: Blueprint<FooterMenuItemId> = ["usage"];

/** 고정 패널의 핀 버튼: 범위(2계층 역할군 서브메뉴 포함). */
const PIN_MENU: Blueprint<PinMenuItemId> = ["all", "workspace", "session"];

/** 파일 브라우저 폴더 항목 우클릭. */
const FOLDER_ITEM_MENU: Blueprint<FolderItemMenuItemId> = [
  "copy-path",
  "rename",
  "change-icon",
  "add-to-workspace",
  "pin-to-home",
  "|",
  "copy",
  "cut",
  "|",
  "delete",
];

/** 파일 브라우저 파일 항목 우클릭. */
const FILE_ITEM_MENU: Blueprint<FileItemMenuItemId> = [
  "copy-path",
  "rename",
  "change-icon",
  "pin-to-home",
  "set-home-background",
  "|",
  "open-target",
  "|",
  "copy-file",
  "cut",
  "|",
  "delete",
];

/** 파일 브라우저 빈 공간 우클릭. */
const FOLDER_EMPTY_MENU: Blueprint<FolderEmptyMenuItemId> = ["paste"];

/** 스킬 베이크 그래프 툴바 ⋯ 버튼. 조건부: import-preset·export-preset(데스크톱에서만). */
const PRESET_MENU: Blueprint<PresetMenuItemId> = ["new-pipeline", "|", "import-preset", "export-preset", "|", "import-node", "|", "system-nodes"];

/** 스킬 화면의 preset 이름 버튼: preset 목록 아래에 붙는다. */
const PRESET_LIST_MENU: Blueprint<PresetListItemId> = ["rename-preset", "duplicate-preset"];
/** 그 옆의 사용처 버튼. */
const PRESET_USE_MENU: Blueprint<PresetUseItemId> = ["use-here", "use-default", "|", "make-default"];

/** Git 그래프·커밋 카드 우클릭·길게 누르기. */
const GIT_COMMIT_MENU: Blueprint<GitCommitMenuItemId> = [
  "copy-short-sha",
  "copy-sha",
  "copy-subject",
  "|",
  "branch-from-commit",
  "set-commit-base",
  "|",
  "checkout-commit",
];

/** 모든 우클릭이 지나는 유일한 조립 경로. 빈 구분선(맨 앞·맨 뒤·연속)은 그리지 않는다. */
export function assemble<Id extends string, Ctx>(
  blueprint: Blueprint<Id>,
  specs: Record<Id, (ctx: Ctx) => ContextMenuEntry | null>,
  ctx: Ctx,
): ContextMenuEntry[] {
  const entries: ContextMenuEntry[] = [];
  let separatorPending = false;
  for (const id of blueprint) {
    if (id === "|") {
      separatorPending = entries.length > 0;
      continue;
    }
    const entry = specs[id as Id](ctx);
    if (!entry) continue;
    entries.push(separatorPending ? { ...entry, separatorBefore: true } : entry);
    separatorPending = false;
  }
  return entries;
}

/** 그래프 노드 우클릭. */
export function buildGraphNodeMenu(ctx: GraphNodeMenuContext): ContextMenuEntry[] {
  return assemble(GRAPH_NODE_MENU, GRAPH_NODE_ITEM_SPECS, ctx);
}

/** 그래프 연결선 우클릭. */
export function buildGraphEdgeMenu(ctx: GraphEdgeMenuContext): ContextMenuEntry[] {
  return assemble(GRAPH_EDGE_MENU, GRAPH_EDGE_ITEM_SPECS, ctx);
}

/** 그래프 빈 곳 우클릭. */
export function buildGraphCanvasMenu(ctx: GraphCanvasMenuContext): ContextMenuEntry[] {
  return assemble(GRAPH_CANVAS_MENU, GRAPH_CANVAS_ITEM_SPECS, ctx);
}

/** 터미널 출력 우클릭 — 고른 글자가 없어도 '전체 선택'은 남는다. */
export function buildTerminalMenu(ctx: TerminalMenuContext): ContextMenuEntry[] {
  return assemble(TERMINAL_MENU, TERMINAL_ITEM_SPECS, ctx);
}

/** 채팅 생각·도구 항목 우클릭 — 대상 항목에 해당하는 접기 설정만 남는다. */
export function buildChatFoldMenu(ctx: ChatFoldMenuContext): ContextMenuEntry[] {
  return assemble(CHAT_FOLD_MENU, CHAT_FOLD_ITEM_SPECS, ctx);
}

/** 사이드바 빈 곳 우클릭. */
export function buildSidebarMenu(ctx: SidebarMenuContext): ContextMenuEntry[] {
  return assemble(SIDEBAR_MENU, SIDEBAR_ITEM_SPECS, ctx);
}

/** 사이드바 기기 이름 버튼 우클릭. */
export function buildHostMenu(ctx: HostMenuContext): ContextMenuEntry[] {
  return assemble(HOST_MENU, HOST_ITEM_SPECS, ctx);
}

/** 워크스페이스 머리줄 우클릭. */
export function buildWorkspaceMenu(ctx: WorkspaceMenuContext): ContextMenuEntry[] {
  return assemble(WORKSPACE_MENU, WORKSPACE_ITEM_SPECS, ctx);
}

/** 탭 칩 우클릭. */
export function buildTabMenu(ctx: TabMenuContext): ContextMenuEntry[] {
  return assemble(TAB_MENU, TAB_ITEM_SPECS, ctx);
}

/** 미리보기 탭과 고정 패널. */
export function buildViewMenu(ctx: ViewMenuContext): ContextMenuEntry[] {
  return assemble(VIEW_MENU, VIEW_ITEM_SPECS, ctx);
}

/** 앱 하단바. */
export function buildFooterMenu(ctx: FooterMenuContext): ContextMenuEntry[] {
  return assemble(FOOTER_MENU, FOOTER_ITEM_SPECS, ctx);
}

/** 고정 패널의 핀 버튼. */
export function buildPinMenu(ctx: PinMenuContext): ContextMenuEntry[] {
  return assemble(PIN_MENU, PIN_ITEM_SPECS, ctx);
}

/** 파일 브라우저 폴더 우클릭. */
export function buildFolderItemMenu(ctx: FolderItemMenuContext): ContextMenuEntry[] {
  return assemble(FOLDER_ITEM_MENU, FOLDER_ITEM_SPECS, ctx);
}

/** 파일 브라우저 파일 우클릭. */
export function buildFileItemMenu(ctx: FileItemMenuContext): ContextMenuEntry[] {
  return assemble(FILE_ITEM_MENU, FILE_ITEM_SPECS, ctx);
}

/** 파일 브라우저 빈 공간 우클릭. */
export function buildFolderEmptyMenu(ctx: FolderEmptyMenuContext): ContextMenuEntry[] {
  return assemble(FOLDER_EMPTY_MENU, FOLDER_EMPTY_SPECS, ctx);
}

/** 스킬 베이크 그래프 툴바 ⋯ 버튼. */
export function buildPresetMenu(ctx: PresetMenuContext): ContextMenuEntry[] {
  return assemble(PRESET_MENU, PRESET_ITEM_SPECS, ctx);
}

export function buildPresetListMenu(ctx: PresetListContext): ContextMenuEntry[] {
  const [first, ...rest] = assemble(PRESET_LIST_MENU, PRESET_LIST_ITEM_SPECS, ctx);
  return [
    ...ctx.presets.map(({ key, label, readable }): ContextMenuEntry =>
      ({ id: "preset-" + key, label, checked: key === ctx.open, disabled: !readable, run: () => ctx.handlers.open(key) })),
    { ...first!, separatorBefore: true }, ...rest,
  ];
}

export const buildPresetUseMenu = (ctx: PresetUseContext): ContextMenuEntry[] => assemble(PRESET_USE_MENU, PRESET_USE_ITEM_SPECS, ctx);

/** Git 커밋 우클릭·길게 누르기. */
export const buildGitCommitMenu = (ctx: GitCommitMenuContext): ContextMenuEntry[] => assemble(GIT_COMMIT_MENU, GIT_COMMIT_ITEM_SPECS, ctx);

/** 프리뷰 홈 화면 앱 아이콘 우클릭·길게 누르기. */
const LAUNCHER_ITEM_MENU: Blueprint<LauncherItemMenuItemId> = ["open", "rename", "|", "remove"];
export const buildLauncherItemMenu = (ctx: LauncherItemMenuContext): ContextMenuEntry[] =>
  assemble(LAUNCHER_ITEM_MENU, LAUNCHER_ITEM_SPECS, ctx);

/** 프리뷰 홈 화면 빈 곳 우클릭·길게 누르기. */
const LAUNCHER_EMPTY_MENU: Blueprint<LauncherEmptyMenuItemId> = [
  "cols-3",
  "cols-4",
  "cols-5",
  "cols-6",
  "|",
  "set-background",
  "clear-background",
];
export const buildLauncherEmptyMenu = (ctx: LauncherEmptyMenuContext): ContextMenuEntry[] =>
  assemble(LAUNCHER_EMPTY_MENU, LAUNCHER_EMPTY_SPECS, ctx);
