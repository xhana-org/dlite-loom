import type { Kind } from "../../../../services/bake";
import { kindLabel } from "../../state/graph.ts";
import type { ContextMenuEntry } from "../contextMenu";
import { chordLabel } from "../shortcuts.ts";

// 로직부 — 항목 정의와 그 판정에 필요한 타입. 목록(어느 메뉴에 뭐가 서는지)은 index.ts.
//
// 규칙 둘:
// - `run`은 한 줄이다. 핸들러를 하나 부른다. 두 단계 이상이면 핸들러(화면 구현)로 내린다.
// - null을 내면 그 항목은 이번 메뉴에서 빠진다(회색 항목 대신 아예 없는 쪽). 회색으로 남길
//   항목은 `disabled`를 쓰고, 왜 남기는지 주석에 적는다.

// ── 그래프 ────────────────────────────────────────────────────────────────────

/** 그래프 단축키의 단일 소스 — Graph.tsx의 키 층과 메뉴의 단축키 안내가 같은 표를 읽는다.
 * 첫 번째 키가 메뉴에 표시된다. */
export const GRAPH_KEYS = {
  remove: ["Delete", "Backspace"],
  selectAll: ["Mod+KeyA"],
  zoomIn: ["Mod+Equal", "Mod+NumpadAdd"],
  zoomOut: ["Mod+Minus", "Mod+NumpadSubtract"],
  fit: ["Mod+Digit0"],
  cancel: ["Escape"],
} as const satisfies Record<string, readonly [string, ...string[]]>;

const keys = (name: keyof typeof GRAPH_KEYS) => chordLabel(GRAPH_KEYS[name][0]);

/** 그래프 메뉴가 부리는 화면 기능 — Graph.tsx가 구현해 넘긴다. 노드·연결선·빈 곳 메뉴가
 * 같은 묶음 하나를 받는다(대상은 문맥이 갖는다). */
export interface GraphMenuHandlers {
  /** 노드 문서 열기 — 더블클릭과 같은 길. */
  edit: (id: string) => void;
  /** 그 노드를 선택하고 연결 고르기를 시작한다(툴바 '↗ 연결'과 같은 상태). */
  connectFrom: (id: string) => void;
  /** 지금 선택(노드 또는 연결선)을 지운다 — 메뉴를 연 자리가 열기 전에 선택을 맞춰 둔다. */
  remove: () => void;
  add: (kind: Kind) => void;
  selectAll: () => void;
  fit: () => void;
  zoomIn: () => void;
  zoomOut: () => void;
}

export type GraphNodeMenuItemId = "edit" | "connect-from" | "delete";

export interface GraphNodeMenuContext {
  /** 우클릭된 노드. 오른쪽 누르기가 이미 이 노드 하나로 선택을 바꿔 둔 상태다(Graph begin). */
  id: string;
  handlers: GraphMenuHandlers;
}

export const GRAPH_NODE_ITEM_SPECS: Record<
  GraphNodeMenuItemId,
  (ctx: GraphNodeMenuContext) => ContextMenuEntry | null
> = {
  edit: ({ id, handlers }) => ({
    id: "edit",
    label: "문서 편집",
    keys: "더블클릭",
    run: () => handlers.edit(id),
  }),
  "connect-from": ({ id, handlers }) => ({
    id: "connect-from",
    label: "여기서 연결",
    run: () => handlers.connectFrom(id),
  }),
  delete: ({ handlers }) => ({
    id: "delete",
    label: "삭제",
    keys: keys("remove"),
    run: () => handlers.remove(),
  }),
};

export type GraphEdgeMenuItemId = "delete-edge";

export interface GraphEdgeMenuContext {
  handlers: GraphMenuHandlers;
}

export const GRAPH_EDGE_ITEM_SPECS: Record<
  GraphEdgeMenuItemId,
  (ctx: GraphEdgeMenuContext) => ContextMenuEntry | null
> = {
  // 연결선 우클릭은 열기 전에 그 선을 선택한다 — Delete 키와 같은 '선택 지우기'다.
  "delete-edge": ({ handlers }) => ({
    id: "delete-edge",
    label: "연결 삭제",
    keys: keys("remove"),
    run: () => handlers.remove(),
  }),
};

export type GraphCanvasMenuItemId = "add" | "select-all" | "fit" | "zoom-in" | "zoom-out";

export interface GraphCanvasMenuContext {
  /** 툴바의 '＋ 종류' 버튼과 같은 목록·순서. */
  kinds: readonly Kind[];
  handlers: GraphMenuHandlers;
}

export const GRAPH_CANVAS_ITEM_SPECS: Record<
  GraphCanvasMenuItemId,
  (ctx: GraphCanvasMenuContext) => ContextMenuEntry | null
> = {
  // 종류 고르기는 한 단계 안으로 — 최상위에 다섯 줄을 늘어놓으면 보기 조작이 밀려난다.
  add: ({ kinds, handlers }) =>
    !kinds.length
      ? null
      : {
          id: "add",
          label: "노드 추가",
          submenu: kinds.map((kind) => ({
            id: `add-${kind}`,
            label: kindLabel(kind),
            run: () => handlers.add(kind),
          })),
        },
  "select-all": ({ handlers }) => ({
    id: "select-all",
    label: "전체 선택",
    keys: keys("selectAll"),
    run: () => handlers.selectAll(),
  }),
  fit: ({ handlers }) => ({
    id: "fit",
    label: "전체 보기",
    keys: keys("fit"),
    run: () => handlers.fit(),
  }),
  "zoom-in": ({ handlers }) => ({
    id: "zoom-in",
    label: "확대",
    keys: keys("zoomIn"),
    run: () => handlers.zoomIn(),
  }),
  "zoom-out": ({ handlers }) => ({
    id: "zoom-out",
    label: "축소",
    keys: keys("zoomOut"),
    run: () => handlers.zoomOut(),
  }),
};

// ── 터미널 ────────────────────────────────────────────────────────────────────

/** 터미널·채팅 출력 위 — 셸 출력은 읽기 전용이라 할 수 있는 일은 글자 고르기·복사뿐이다.
 * 붙여넣기는 입력칸(네이티브 메뉴·Ctrl+V)의 몫이다. */
export type TerminalMenuItemId = "copy-text" | "select-all-text";

export interface TerminalMenuContext {
  /** 지금 보이는 출력(터미널 화면 또는 채팅 피드) 안에 잡힌 선택 글자 — 밖이면 빈 문자열. */
  selectedText: string;
  /** 지금 보이는 출력 루트 — '전체 선택'의 범위. */
  body: HTMLElement;
}

export const TERMINAL_ITEM_SPECS: Record<
  TerminalMenuItemId,
  (ctx: TerminalMenuContext) => ContextMenuEntry | null
> = {
  // 고른 글자가 없으면 복사할 것도 없다 — 회색 대신 뺀다. Ctrl+C도 선택이 있을 때만
  // 복사로 남고(없으면 셸 중단 키) 같은 조건이다(Terminal keydown).
  "copy-text": ({ selectedText }) =>
    selectedText === ""
      ? null
      : {
          id: "copy-text",
          label: "복사",
          keys: "Ctrl+C",
          run: () => void navigator.clipboard.writeText(selectedText),
        },
  "select-all-text": ({ body }) => ({
    id: "select-all-text",
    label: "전체 선택",
    run: () => window.getSelection()?.selectAllChildren(body),
  }),
};

// ── 사이드바(워크스페이스·탭 칩) ───────────────────────────────────────────────

/** 사이드바 메뉴가 부리는 화면 기능 — Sidebar.tsx가 구현해 넘긴다. */
export interface SidebarMenuHandlers {
  /** 새 워크스페이스. withFolder면 폴더를 먼저 고르고(취소하면 아무것도 안 함), 아니면 홈 폴더. */
  addWorkspace: (withFolder: boolean) => void;
  addTab: (workspace: string) => void;
  /** 워크스페이스·탭 이름을 그 자리에서 고치기 시작한다(더블클릭과 같은 길). */
  rename: (id: string) => void;
  chooseFolder: (workspace: string) => void;
  clearFolder: (workspace: string) => void;
  toggle: (workspace: string) => void;
  closeWorkspace: (workspace: string) => void;
  closeTab: (tab: string) => void;
  closeOtherTabs: (tab: string) => void;
}

export type SidebarMenuItemId = "add-workspace-folder" | "add-workspace-blank";

export interface SidebarMenuContext {
  /** 워크스페이스를 더 만들 수 있는지(한도 MAX_WORKSPACES). */
  canAdd: boolean;
  /** No folder dialog here (a paired device): folder items are left out. */
  noPicker?: boolean;
  handlers: SidebarMenuHandlers;
}

export const SIDEBAR_ITEM_SPECS: Record<
  SidebarMenuItemId,
  (ctx: SidebarMenuContext) => ContextMenuEntry | null
> = {
  "add-workspace-folder": ({ canAdd, noPicker, handlers }) =>
    !canAdd || noPicker ? null : { id: "add-workspace-folder", label: "폴더로 새 워크스페이스…", run: () => handlers.addWorkspace(true) },
  "add-workspace-blank": ({ canAdd, handlers }) =>
    !canAdd ? null : { id: "add-workspace-blank", label: "빈 워크스페이스(홈 폴더)", run: () => handlers.addWorkspace(false) },
};

export type WorkspaceMenuItemId =
  | "new-tab" | "rename-workspace" | "choose-folder" | "clear-folder" | "toggle-chips" | "close-workspace";

export interface WorkspaceMenuContext {
  id: string;
  hasFolder: boolean;
  /** No folder dialog here (a paired device): folder items are left out. */
  noPicker?: boolean;
  collapsed: boolean;
  /** 탭을 더 열 수 있는지(한도 MAX_TABS). */
  canAddTab: boolean;
  /** 마지막 워크스페이스는 닫지 않는다. */
  onlyOne: boolean;
  /** 열린 탭 수 — 닫기 항목에 셸이 몇 개 끝나는지 적는다. */
  tabs: number;
  handlers: SidebarMenuHandlers;
}

export const WORKSPACE_ITEM_SPECS: Record<
  WorkspaceMenuItemId,
  (ctx: WorkspaceMenuContext) => ContextMenuEntry | null
> = {
  "new-tab": ({ id, canAddTab, handlers }) =>
    !canAddTab ? null : { id: "new-tab", label: "새 탭", run: () => handlers.addTab(id) },
  "rename-workspace": ({ id, handlers }) => ({
    id: "rename-workspace", label: "이름 바꾸기", keys: "더블클릭", run: () => handlers.rename(id),
  }),
  "choose-folder": ({ id, hasFolder, noPicker, handlers }) => noPicker ? null : ({
    id: "choose-folder", label: hasFolder ? "폴더 바꾸기…" : "폴더 지정…", run: () => handlers.chooseFolder(id),
  }),
  "clear-folder": ({ id, hasFolder, handlers }) =>
    !hasFolder ? null : { id: "clear-folder", label: "폴더 해제(홈 폴더)", run: () => handlers.clearFolder(id) },
  "toggle-chips": ({ id, collapsed, handlers }) => ({
    id: "toggle-chips", label: collapsed ? "탭 펼치기" : "탭 접기", run: () => handlers.toggle(id),
  }),
  "close-workspace": ({ id, onlyOne, tabs, handlers }) =>
    onlyOne ? null : {
      id: "close-workspace", label: tabs ? `워크스페이스 닫기(셸 ${tabs}개 종료)` : "워크스페이스 닫기",
      run: () => handlers.closeWorkspace(id),
    },
};

export type TabMenuItemId = "rename-tab" | "close-tab" | "close-other-tabs";

export interface TabMenuContext {
  id: string;
  /** 같은 워크스페이스에 다른 탭이 있는지. */
  hasOthers: boolean;
  handlers: SidebarMenuHandlers;
}

export const TAB_ITEM_SPECS: Record<TabMenuItemId, (ctx: TabMenuContext) => ContextMenuEntry | null> = {
  "rename-tab": ({ id, handlers }) => ({
    id: "rename-tab", label: "이름 바꾸기", keys: "더블클릭", run: () => handlers.rename(id),
  }),
  "close-tab": ({ id, handlers }) => ({
    id: "close-tab", label: "탭 닫기(셸 종료)", keys: "가운데 클릭", run: () => handlers.closeTab(id),
  }),
  "close-other-tabs": ({ id, hasOthers, handlers }) =>
    !hasOthers ? null : { id: "close-other-tabs", label: "다른 탭 닫기", run: () => handlers.closeOtherTabs(id) },
};
