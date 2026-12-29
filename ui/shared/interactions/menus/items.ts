import type { Kind } from "../../../services/bake";
import type { PaneSide } from "../../../services/workspaces";
import { kindLabel } from "../../nodeKinds.ts";
import { roleLabel } from "../../state/agentLabels.ts";
import { FILE_OPEN_TARGETS, type FileOpenTarget } from "../../state/fileOpenTarget.ts";
import type { ContextMenuEntry } from "../contextMenu";
import { chordLabel } from "../shortcuts.ts";
import type { SettingKey } from "../../settingsCatalog.ts";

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
  /** 지금 선택(노드 또는 연결선)을 지운다 — 메뉴를 연 자리가 열기 전에 선택을 맞춰 둔다. */
  remove: () => void;
  /** 노드 하나를 `.toml` 파일로 내보낸다. */
  exportNode: (id: string) => void;
  add: (kind: Kind) => void;
  selectAll: () => void;
  fit: () => void;
  zoomIn: () => void;
  zoomOut: () => void;
}

export type GraphNodeMenuItemId = "edit" | "export-node" | "delete";

export interface GraphNodeMenuContext {
  /** 우클릭된 노드. 오른쪽 누르기가 이미 이 노드 하나로 선택을 바꿔 둔 상태다(Graph begin). */
  id: string;
  /** 지울 수 없는 노드(진입점)는 삭제 항목을 싣지 않는다. */
  fixed?: boolean;
  /** 데스크톱 파일 대화상자를 쓸 수 있는지. */
  native?: boolean;
  handlers: GraphMenuHandlers;
}

export const GRAPH_NODE_ITEM_SPECS: Record<
  GraphNodeMenuItemId,
  (ctx: GraphNodeMenuContext) => ContextMenuEntry | null
> = {
  "export-node": ({ id, fixed, native, handlers }) =>
    fixed || !native ? null : { id: "export-node", label: "노드 내보내기(.toml)…", run: () => handlers.exportNode(id) },
  edit: ({ id, handlers }) => ({
    id: "edit",
    label: "문서 편집",
    keys: "더블클릭",
    run: () => handlers.edit(id),
  }),
  delete: ({ fixed, handlers }) => fixed ? null : ({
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

/** 터미널 출력 위 — 셸 출력은 읽기 전용이라 할 수 있는 일은 글자 고르기·복사뿐이다.
 * 붙여넣기는 입력칸(네이티브 메뉴·Ctrl+V)의 몫이다. */
export type TerminalMenuItemId = "copy-text" | "select-all-text";

export interface TerminalMenuContext {
  /** 지금 보이는 터미널 출력 안에 잡힌 선택 글자 — 밖이면 빈 문자열. */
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

// ── 채팅 접기/펼치기 설정 ──────────────────────────────────────────────────────

export type ChatFoldSettingKey = Extract<SettingKey, `chat.fold${string}`>;

export type ChatFoldMenuItemId = ChatFoldSettingKey;

export type ChatFoldMode = "show" | "fold" | "hide";

export interface ChatFoldMenuContext {
  /** 우클릭된 대상에 해당하는 표시 설정 키 목록(settingsCatalog의 chat.fold* 항목). */
  keys: readonly ChatFoldSettingKey[];
  /** 각 설정의 현재 값("show" = 펼치기, "fold" = 접기, "hide" = 숨기기). */
  modes: Readonly<Record<ChatFoldSettingKey, ChatFoldMode>>;
  /** 설정 변경 핸들러. */
  set: (key: ChatFoldSettingKey, next: ChatFoldMode) => void;
}

const CHAT_FOLD_LABELS: Record<ChatFoldSettingKey, string> = {
  "chat.foldThought": "생각",
  "chat.foldRead": "읽기 도구",
  "chat.foldSearch": "검색 도구",
  "chat.foldEdit": "수정 도구",
  "chat.foldExecute": "실행 도구",
  "chat.foldOther": "기타 도구",
};

function chatFoldSpec(key: ChatFoldSettingKey) {
  return ({ keys, modes, set }: ChatFoldMenuContext): ContextMenuEntry | null => {
    if (!keys.includes(key)) return null;
    const isFolded = modes[key] !== "show";
    return {
      id: key,
      label: `${CHAT_FOLD_LABELS[key]} 기본 ${isFolded ? "펼치기" : "접기"}`,
      run: () => set(key, isFolded ? "show" : "fold"),
    };
  };
}

export const CHAT_FOLD_ITEM_SPECS: Record<
  ChatFoldMenuItemId,
  (ctx: ChatFoldMenuContext) => ContextMenuEntry | null
> = {
  "chat.foldThought": chatFoldSpec("chat.foldThought"),
  "chat.foldRead": chatFoldSpec("chat.foldRead"),
  "chat.foldSearch": chatFoldSpec("chat.foldSearch"),
  "chat.foldEdit": chatFoldSpec("chat.foldEdit"),
  "chat.foldExecute": chatFoldSpec("chat.foldExecute"),
  "chat.foldOther": chatFoldSpec("chat.foldOther"),
};

// ── 사이드바(워크스페이스·탭 칩) ───────────────────────────────────────────────

/** 사이드바 메뉴가 부리는 화면 기능 — Sidebar.tsx가 구현해 넘긴다. */
export interface SidebarMenuHandlers {
  /** 새 워크스페이스. withFolder면 폴더를 먼저 고르고(취소하면 아무것도 안 함), 아니면 홈 폴더. */
  addWorkspace: (withFolder: boolean) => void;
  closeWorkspace: (workspace: string) => void;
  closeTab: (tab: string) => void;
  deleteTab: (tab: string) => void;
}

export type SidebarMenuItemId = "add-workspace-folder" | "add-workspace-blank";

export interface SidebarMenuContext {
  /** 워크스페이스를 더 만들 수 있는지(한도 MAX_WORKSPACES). */
  canAdd: boolean;
  handlers: SidebarMenuHandlers;
}

export const SIDEBAR_ITEM_SPECS: Record<
  SidebarMenuItemId,
  (ctx: SidebarMenuContext) => ContextMenuEntry | null
> = {
  "add-workspace-folder": ({ canAdd, handlers }) =>
    !canAdd ? null : { id: "add-workspace-folder", label: "새 워크스페이스", run: () => handlers.addWorkspace(true) },
  "add-workspace-blank": ({ canAdd, handlers }) =>
    !canAdd ? null : { id: "add-workspace-blank", label: "빈 워크스페이스(홈 폴더)", run: () => handlers.addWorkspace(false) },
};

export type WorkspaceMenuItemId = "close-workspace";

export interface WorkspaceMenuContext {
  id: string;
  onlyOne: boolean;
  handlers: SidebarMenuHandlers;
}

export const WORKSPACE_ITEM_SPECS: Record<WorkspaceMenuItemId, (ctx: WorkspaceMenuContext) => ContextMenuEntry> = {
  "close-workspace": ({ id, onlyOne, handlers }) => ({
    id: "close-workspace", label: "워크스페이스 닫기", icon: "close", disabled: onlyOne,
    run: onlyOne ? undefined : () => handlers.closeWorkspace(id),
  }),
};

export interface HostMenuHandlers {
  rename: () => void;
  resetAlias: () => void;
}

export type HostMenuItemId = "rename-host" | "reset-host-alias";

export interface HostMenuContext {
  /** 사용자가 지정한 별명이 있는지 — 없으면 기본 이름 복원 항목은 뺀다. */
  hasAlias: boolean;
  handlers: HostMenuHandlers;
}

export const HOST_ITEM_SPECS: Record<HostMenuItemId, (ctx: HostMenuContext) => ContextMenuEntry | null> = {
  "rename-host": ({ handlers }) => ({
    id: "rename-host", label: "별명 변경", icon: "pencil", run: () => handlers.rename(),
  }),
  "reset-host-alias": ({ hasAlias, handlers }) =>
    !hasAlias ? null : { id: "reset-host-alias", label: "기본 이름 사용", icon: "close", run: () => handlers.resetAlias() },
};

export type TabMenuItemId = "close-tab" | "delete-tab" | "copy-id";

export interface TabMenuContext {
  id: string;
  terminal?: boolean;
  handlers: SidebarMenuHandlers;
}

export const TAB_ITEM_SPECS: Record<TabMenuItemId, (ctx: TabMenuContext) => ContextMenuEntry | null> = {
  "close-tab": ({ id, handlers }) => ({
    id: "close-tab", label: "닫기", icon: "close", run: () => handlers.closeTab(id),
  }),
  "delete-tab": ({ id, terminal, handlers }) =>
    terminal ? null : { id: "delete-tab", label: "세션 삭제", icon: "trash", run: () => handlers.deleteTab(id) },
  "copy-id": () => ({ id: "copy-id", label: "ID 복사", icon: "copy", disabled: true }),
};

// ── 파일 브라우저(프리뷰 폴더 뷰) ──────────────────────────────────────────────

/** 폴더 뷰 우클릭 메뉴가 부리는 화면 기능 — FolderView.tsx가 구현해 넘긴다. */
export interface FileBrowserMenuHandlers {
  setOpenTarget?: (target: FileOpenTarget) => void;
  changeIcon?: (path: string, name: string, folder: boolean, presetPattern?: string, open?: boolean) => void;
  copyPath: (path: string) => void;
  rename: (path: string) => void;
  addToWorkspace?: (path: string, name: string) => void;
  pinToHome?: (path: string, name: string) => void;
  setHomeBackground?: (path: string) => void;
  copy: (path: string) => void;
  cut: (path: string) => void;
  paste: () => void;
  remove: (path: string, name: string, isDir: boolean) => void;
}

export type ViewMenuItemId = `pin-${PaneSide}` | "unpin" | "close-view";

/** 미리보기 탭과 고정 패널이 같이 쓴다. */
export interface ViewMenuContext {
  /** 고정된 패널인지. 아니면 탭이다. 고정된 것은 끌어서 옮긴다. */
  pinned: boolean;
  /** 고정할 수 있는 보기인지(빈 탭, 원격 기기의 웹 탭은 아니다). */
  pinnable: boolean;
  /** 탭으로 받아 줄 세션이 화면에 있는지. */
  hasSession: boolean;
  handlers: { pin: (side: PaneSide) => void; unpin: () => void; close: () => void };
}

const pinSpec = (side: PaneSide, label: string) => ({ pinned, pinnable, handlers }: ViewMenuContext): ContextMenuEntry | null =>
  pinned || !pinnable ? null : { id: "pin-" + side, label, run: () => handlers.pin(side) };

export const VIEW_ITEM_SPECS: Record<ViewMenuItemId, (ctx: ViewMenuContext) => ContextMenuEntry | null> = {
  "pin-header": pinSpec("header", "채팅 위에 고정"),
  "pin-composer": pinSpec("composer", "입력창 위에 고정"),
  "pin-sidebar_right": pinSpec("sidebar_right", "오른쪽에 고정"),
  "pin-footer": pinSpec("footer", "하단바에 고정"),
  unpin: ({ pinned, hasSession, handlers }) =>
    !pinned || !hasSession ? null : { id: "unpin", label: "탭으로 되돌리기", run: () => handlers.unpin() },
  "close-view": ({ handlers }) => ({ id: "close-view", label: "닫기", icon: "close", run: () => handlers.close() }),
};

export type FooterMenuItemId = "usage";

/** 앱 하단바. */
export interface FooterMenuContext {
  usageShown: boolean;
  /** 배치를 바꿀 수 있는 기기인지. */
  canManage: boolean;
  showUsage: (on: boolean) => void;
}

export const FOOTER_ITEM_SPECS: Record<FooterMenuItemId, (ctx: FooterMenuContext) => ContextMenuEntry | null> = {
  usage: ({ usageShown, canManage, showUsage }) =>
    !canManage ? null : { id: "usage", label: usageShown ? "사용량 숨기기" : "사용량 표시", run: () => showUsage(!usageShown) },
};

export type PinReach = "session" | "workspace" | "all";

export interface PinMenuContext {
  /** 지금 고정된 범위. */
  reach: PinReach;
  /** 화면에 세션이 있는지. */
  hasSession: boolean;
  /** 이 역할의 세션에만 보인다. 없으면 모든 역할. */
  role?: string;
  /** 화면에 있는 세션의 역할(`standalone`, `terminal`, 또는 역할 경로). */
  shownRole?: string;
  handlers: { pick: (reach: PinReach, role?: string) => void };
}
export type PinMenuItemId = PinReach;

function pinScopeSpec(to: "all" | "workspace", label: string, terminalLabel: string) {
  return ({ reach, role, shownRole, handlers }: PinMenuContext): ContextMenuEntry => {
    if (shownRole === "terminal") {
      return {
        id: "reach-" + to,
        label: terminalLabel,
        checked: reach === to,
        run: () => handlers.pick(to, "terminal"),
      };
    }
    const one = role ?? shownRole;
    if (one === undefined) {
      return {
        id: "reach-" + to,
        label,
        checked: reach === to,
        run: () => handlers.pick(to),
      };
    }
    return {
      id: "reach-" + to,
      label,
      checked: reach === to,
      submenu: [
        { id: `reach-${to}-any`, label: "모든 역할", checked: reach === to && role === undefined, run: () => handlers.pick(to) },
        { id: `reach-${to}-role`, label: `${roleLabel(one)} 역할군에만 고정`, checked: reach === to && role === one, run: () => handlers.pick(to, one) },
      ],
    };
  };
}

export const PIN_ITEM_SPECS: Record<PinMenuItemId, (ctx: PinMenuContext) => ContextMenuEntry | null> = {
  all: pinScopeSpec("all", "모든 워크스페이스에 고정", "모든 터미널에 고정"),
  workspace: pinScopeSpec("workspace", "현재 워크스페이스에 고정", "현재 워크스페이스에 고정"),
  session: ({ reach, hasSession, shownRole, handlers }) => ({
    id: "reach-session",
    label: shownRole === "terminal" ? "현재 터미널에만 고정" : "현재 화면에만 고정",
    checked: reach === "session",
    disabled: !hasSession,
    run: () => handlers.pick("session"),
  }),
};

export type FolderItemMenuItemId =
  | "copy-path"
  | "rename"
  | "change-icon"
  | "add-to-workspace"
  | "pin-to-home"
  | "copy"
  | "cut"
  | "delete";

export interface FolderItemMenuContext {
  path: string;
  name: string;
  /** 드라이브 루트 등 직접 수정·삭제할 수 없는 항목. */
  isRoot?: boolean;
  /** 매핑 없이 기본 폴더 아이콘으로 표시 중인지. true면 '현재 폴더 / 현재 유형' 2계층 메뉴를 연다. */
  isDefaultIcon?: boolean;
  /** 현재 트리에서 펼쳐져 있는지(기본 폴더의 '현재 유형'이 열린/접힌 폴더를 구분한다). */
  isOpen?: boolean;
  handlers: FileBrowserMenuHandlers;
}

export const FOLDER_ITEM_SPECS: Record<
  FolderItemMenuItemId,
  (ctx: FolderItemMenuContext) => ContextMenuEntry | null
> = {
  "copy-path": ({ path, handlers }) => ({
    id: "copy-path",
    label: "경로 복사",
    icon: "clipboard-copy",
    run: () => handlers.copyPath(path),
  }),
  rename: ({ path, isRoot, handlers }) => ({
    id: "rename",
    label: "이름 변경",
    icon: "pencil",
    disabled: isRoot,
    run: isRoot ? undefined : () => handlers.rename(path),
  }),
  "change-icon": ({ path, name, isDefaultIcon, isOpen, handlers }) =>
    !handlers.changeIcon
      ? null
      : isDefaultIcon
        ? {
            id: "change-icon",
            label: "아이콘 변경",
            icon: "paw-print",
            submenu: [
              { id: "change-icon-current", label: "현재 폴더", run: () => handlers.changeIcon?.(path, name, true, undefined, isOpen) },
              {
                id: "change-icon-type",
                label: isOpen ? "현재 유형 (열린 폴더)" : "현재 유형 (접힌 폴더)",
                run: () => handlers.changeIcon?.(path, name, true, isOpen ? "default:folder-open" : "default:folder", isOpen),
              },
            ],
          }
        : {
            id: "change-icon",
            label: "아이콘 변경…",
            icon: "paw-print",
            run: () => handlers.changeIcon?.(path, name, true),
          },
  "add-to-workspace": ({ path, name, handlers }) =>
    !handlers.addToWorkspace
      ? null
      : {
          id: "add-to-workspace",
          label: "워크스페이스에 추가",
          icon: "folder-plus",
          run: () => handlers.addToWorkspace?.(path, name),
        },
  "pin-to-home": ({ path, name, handlers }) =>
    !handlers.pinToHome
      ? null
      : {
          id: "pin-to-home",
          label: "홈 화면에 고정",
          icon: "star",
          run: () => handlers.pinToHome?.(path, name),
        },
  copy: ({ path, isRoot, handlers }) => ({
    id: "copy",
    label: "복사",
    icon: "copy",
    disabled: isRoot,
    run: isRoot ? undefined : () => handlers.copy(path),
  }),
  cut: ({ path, isRoot, handlers }) => ({
    id: "cut",
    label: "잘라내기",
    icon: "scissors",
    disabled: isRoot,
    run: isRoot ? undefined : () => handlers.cut(path),
  }),
  delete: ({ path, name, isRoot, handlers }) => ({
    id: "delete",
    label: "삭제",
    icon: "trash",
    disabled: isRoot,
    run: isRoot ? undefined : () => handlers.remove(path, name, true),
  }),
};

export type FileItemMenuItemId = "open-target" | "copy-path" | "rename" | "change-icon" | "pin-to-home" | "set-home-background" | "copy-file" | "cut" | "delete";

export interface FileItemMenuContext {
  path: string;
  name: string;
  isImage?: boolean;
  /** 매핑 없이 기본 파일 아이콘으로 표시 중인지. true면 '현재 파일 / 현재 유형' 2계층 메뉴를 연다. */
  isDefaultIcon?: boolean;
  /** 현재 화면 컨텍스트(채팅/터미널)의 파일 열기 위치. */
  openTarget?: FileOpenTarget;
  handlers: FileBrowserMenuHandlers;
}

export const FILE_ITEM_SPECS: Record<
  FileItemMenuItemId,
  (ctx: FileItemMenuContext) => ContextMenuEntry | null
> = {
  "open-target": ({ openTarget, handlers }) =>
    !openTarget || !handlers.setOpenTarget
      ? null
      : {
          id: "open-target",
          label: "여는 위치",
          icon: "columns-2-plus-left",
          submenu: FILE_OPEN_TARGETS.map(({ id, label }) => ({
            id: `open-target-${id}`,
            label,
            checked: openTarget === id,
            run: () => handlers.setOpenTarget?.(id),
          })),
        },
  "copy-path": ({ path, handlers }) => ({
    id: "copy-path",
    label: "경로 복사",
    icon: "clipboard-copy",
    run: () => handlers.copyPath(path),
  }),
  rename: ({ path, handlers }) => ({
    id: "rename",
    label: "이름 변경",
    icon: "pencil",
    run: () => handlers.rename(path),
  }),
  "change-icon": ({ path, name, isDefaultIcon, handlers }) =>
    !handlers.changeIcon
      ? null
      : isDefaultIcon
        ? {
            id: "change-icon",
            label: "아이콘 변경",
            icon: "paw-print",
            submenu: [
              { id: "change-icon-current", label: "현재 파일", run: () => handlers.changeIcon?.(path, name, false) },
              { id: "change-icon-type", label: "현재 유형 (기본 파일)", run: () => handlers.changeIcon?.(path, name, false, "default:file") },
            ],
          }
        : {
            id: "change-icon",
            label: "아이콘 변경…",
            icon: "paw-print",
            run: () => handlers.changeIcon?.(path, name, false),
          },
  "pin-to-home": ({ path, name, handlers }) =>
    !handlers.pinToHome
      ? null
      : {
          id: "pin-to-home",
          label: "홈 화면에 고정",
          icon: "star",
          run: () => handlers.pinToHome?.(path, name),
        },
  "set-home-background": ({ path, isImage, handlers }) =>
    !isImage || !handlers.setHomeBackground
      ? null
      : {
          id: "set-home-background",
          label: "홈 배경으로 설정",
          run: () => handlers.setHomeBackground?.(path),
        },
  "copy-file": ({ path, handlers }) => ({
    id: "copy-file",
    label: "파일 복사",
    icon: "copy",
    run: () => handlers.copy(path),
  }),
  cut: ({ path, handlers }) => ({
    id: "cut",
    label: "잘라내기",
    icon: "scissors",
    run: () => handlers.cut(path),
  }),
  delete: ({ path, name, handlers }) => ({
    id: "delete",
    label: "삭제",
    icon: "trash",
    run: () => handlers.remove(path, name, false),
  }),
};

export type FolderEmptyMenuItemId = "paste";

export interface FolderEmptyMenuContext {
  /** 붙여넣을 복사/잘라내기 항목이 있는지 — 비어 있으면 회색으로 남긴다(탐색기 관례). */
  canPaste: boolean;
  handlers: FileBrowserMenuHandlers;
}

export const FOLDER_EMPTY_SPECS: Record<
  FolderEmptyMenuItemId,
  (ctx: FolderEmptyMenuContext) => ContextMenuEntry | null
> = {
  paste: ({ canPaste, handlers }) => ({
    id: "paste",
    label: "붙여넣기",
    icon: "clipboard-paste",
    disabled: !canPaste,
    run: canPaste ? () => handlers.paste() : undefined,
  }),
};

// ── 스킬 베이크 프리셋(그래프 툴바 ⋯ 메뉴) ────────────────────────────────────────

/** 프리셋 ⋯ 메뉴가 부리는 기능 — PresetTools.tsx가 fileSession으로 구현해 넘긴다. 새 파이프라인과 가져오기는
 * 지금 프리셋을 저장한 뒤 새 프리셋으로 연다. */
export interface PresetMenuHandlers {
  newPipeline: () => void;
  importPreset: () => void;
  exportPreset: () => void;
  /** 노드 하나의 `.toml`을 열린 프리셋에 더한다. */
  importNode: () => void;
  showSystem: (on: boolean) => void;
}

export type PresetMenuItemId = "new-pipeline" | "import-preset" | "export-preset" | "import-node" | "system-nodes";

export interface PresetMenuContext {
  /** 프리셋을 바꿀 권한이 있는지. */
  canManage: boolean;
  /** 데스크톱 파일 대화상자를 쓸 수 있는지(가져오기·내보내기). */
  native: boolean;
  /** 앱이 넣은 시스템 노드가 보이는지. */
  system: boolean;
  handlers: PresetMenuHandlers;
}

export const PRESET_ITEM_SPECS: Record<PresetMenuItemId, (ctx: PresetMenuContext) => ContextMenuEntry | null> = {
  "new-pipeline": ({ canManage, handlers }) => ({
    id: "new-pipeline", label: "새 파이프라인", disabled: !canManage, run: handlers.newPipeline,
  }),
  "import-preset": ({ native, canManage, handlers }) =>
    !native ? null : { id: "import-preset", label: "구성 가져오기(.loom)…", disabled: !canManage, run: handlers.importPreset },
  "export-preset": ({ native, handlers }) =>
    !native ? null : { id: "export-preset", label: "구성 폴더로 내보내기…", run: handlers.exportPreset },
  "import-node": ({ native, canManage, handlers }) =>
    !native ? null : { id: "import-node", label: "노드 가져오기(.toml)…", disabled: !canManage, run: handlers.importNode },
  "system-nodes": ({ system, handlers }) => ({ id: "system-nodes", label: "시스템 노드 표시", checked: system, run: () => handlers.showSystem(!system) }),
};

/** 스킬 화면이 여는 preset 고르기 메뉴. 여기서는 열어 보기만 하고, 워크스페이스에 적용하는 것은 `PresetUseContext`의 메뉴다. */
export interface PresetListContext {
  presets: readonly { key: string; label: string; readable: boolean }[];
  /** 편집기에 열려 있는 것. */
  open: string;
  canManage: boolean;
  handlers: { open: (key: string) => void; rename: () => void; duplicate: () => void };
}
export type PresetListItemId = "rename-preset" | "duplicate-preset";
export const PRESET_LIST_ITEM_SPECS: Record<PresetListItemId, (ctx: PresetListContext) => ContextMenuEntry | null> = {
  "rename-preset": ({ canManage, handlers }) => ({ id: "rename-preset", label: "이름 바꾸기", icon: "pencil", disabled: !canManage, run: handlers.rename }),
  "duplicate-preset": ({ canManage, handlers }) => ({ id: "duplicate-preset", label: "복제", icon: "copy", disabled: !canManage, run: handlers.duplicate }),
};

/** 열려 있는 preset을 어디에 쓸지 정하는 메뉴. */
export interface PresetUseContext {
  /** 보고 있는 워크스페이스. 없으면 전체 기본만 정한다. */
  workspace: string | null;
  /** 그 워크스페이스가 열려 있는 preset을 스스로 골랐는지, 다른 것이라도 골랐는지. */
  chosen: boolean;
  own: boolean;
  /** 열려 있는 preset이 전체 기본인지. */
  isDefault: boolean;
  canManage: boolean;
  handlers: { workspace: () => void; inherit: () => void; all: () => void };
}
export type PresetUseItemId = "use-here" | "use-default" | "make-default";
export const PRESET_USE_ITEM_SPECS: Record<PresetUseItemId, (ctx: PresetUseContext) => ContextMenuEntry | null> = {
  "use-here": ({ workspace, chosen, canManage, handlers }) => workspace === null ? null
    : { id: "use-here", label: `${workspace}에 적용`, checked: chosen, disabled: !canManage, run: handlers.workspace },
  "use-default": ({ workspace, own, canManage, handlers }) => workspace === null ? null
    : { id: "use-default", label: `${workspace}에서 전체 기본 따르기`, checked: !own, disabled: !canManage, run: handlers.inherit },
  "make-default": ({ isDefault, canManage, handlers }) =>
    ({ id: "make-default", label: "전체 기본으로 지정", checked: isDefault, disabled: !canManage, run: handlers.all }),
};

export type GitCommitMenuItemId =
  | "copy-short-sha"
  | "copy-sha"
  | "copy-subject"
  | "branch-from-commit"
  | "set-commit-base"
  | "checkout-commit";

export interface GitCommitMenuHandlers {
  copyShort: (short: string) => void;
  copyFull: (oid: string) => void;
  copySubject: (subject: string) => void;
  createBranchFrom: (oid: string) => void;
  setAsBase: (oid: string) => void;
  checkout: (oid: string) => void;
}

export interface GitCommitMenuContext {
  oid: string;
  short: string;
  subject: string;
  canManage: boolean;
  handlers: GitCommitMenuHandlers;
}

export const GIT_COMMIT_ITEM_SPECS: Record<GitCommitMenuItemId, (ctx: GitCommitMenuContext) => ContextMenuEntry | null> = {
  "copy-short-sha": ({ short, handlers }) => ({
    id: "copy-short-sha",
    label: `짧은 해시 복사 (${short})`,
    icon: "clipboard-copy",
    run: () => handlers.copyShort(short),
  }),
  "copy-sha": ({ oid, handlers }) => ({
    id: "copy-sha",
    label: "전체 해시 복사",
    icon: "clipboard-copy",
    run: () => handlers.copyFull(oid),
  }),
  "copy-subject": ({ subject, handlers }) => !subject ? null : ({
    id: "copy-subject",
    label: "커밋 메시지 복사",
    icon: "copy",
    run: () => handlers.copySubject(subject),
  }),
  "branch-from-commit": ({ oid, canManage, handlers }) => !canManage ? null : ({
    id: "branch-from-commit",
    label: "여기서 새 브랜치 만들기",
    run: () => handlers.createBranchFrom(oid),
  }),
  "set-commit-base": ({ oid, canManage, handlers }) => !canManage ? null : ({
    id: "set-commit-base",
    label: "이 커밋을 비교 기준으로",
    run: () => handlers.setAsBase(oid),
  }),
  "checkout-commit": ({ oid, canManage, handlers }) => !canManage ? null : ({
    id: "checkout-commit",
    label: "이 커밋으로 체크아웃",
    run: () => handlers.checkout(oid),
  }),
};

// ── 프리뷰 홈 화면(런처) ───────────────────────────────────────────────────────

export type LauncherItemMenuItemId = "open" | "rename" | "remove";

export interface LauncherItemMenuContext {
  address: string;
  removable?: boolean;
  handlers: {
    open: (address: string) => void;
    rename: (address: string) => void;
    remove: (address: string) => void;
  };
}

export const LAUNCHER_ITEM_SPECS: Record<
  LauncherItemMenuItemId,
  (ctx: LauncherItemMenuContext) => ContextMenuEntry | null
> = {
  open: ({ address, handlers }) => ({
    id: "open",
    label: "열기",
    run: () => handlers.open(address),
  }),
  rename: ({ address, handlers }) => ({
    id: "rename",
    label: "이름 변경",
    icon: "pencil",
    run: () => handlers.rename(address),
  }),
  remove: ({ address, removable = true, handlers }) => removable ? ({
    id: "remove",
    label: "홈에서 제거",
    icon: "trash",
    run: () => handlers.remove(address),
  }) : null,
};

export type LauncherEmptyMenuItemId =
  | "cols-3"
  | "cols-4"
  | "cols-5"
  | "cols-6"
  | "set-background"
  | "clear-background";

export interface LauncherEmptyMenuContext {
  gridCols: number;
  hasBackground: boolean;
  handlers: {
    setGridCols: (cols: number) => void;
    setBackground: () => void;
    clearBackground: () => void;
  };
}

const colsSpec = (n: number) => ({ gridCols, handlers }: LauncherEmptyMenuContext): ContextMenuEntry => ({
  id: `cols-${n}`,
  label: `${n}열`,
  checked: gridCols === n,
  run: () => handlers.setGridCols(n),
});

export const LAUNCHER_EMPTY_SPECS: Record<
  LauncherEmptyMenuItemId,
  (ctx: LauncherEmptyMenuContext) => ContextMenuEntry | null
> = {
  "cols-3": colsSpec(3),
  "cols-4": colsSpec(4),
  "cols-5": colsSpec(5),
  "cols-6": colsSpec(6),
  "set-background": ({ handlers }) => ({
    id: "set-background",
    label: "배경 이미지 설정",
    run: () => handlers.setBackground(),
  }),
  "clear-background": ({ hasBackground, handlers }) =>
    !hasBackground ? null : {
      id: "clear-background",
      label: "배경 이미지 제거",
      icon: "trash",
      run: () => handlers.clearBackground(),
    },
};
