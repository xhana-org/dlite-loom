import type { DialogItem } from "../dialog";
import { closeButton, type DialogSpecs } from "./shared.ts";

// ── 프리뷰 홈 화면 다이얼로그(설치된 플러그인 · 이름 변경 · 배경 설정) ────────────

export interface LauncherPluginEntry {
  title: string;
  address: string;
  pinned: boolean;
}

export interface LauncherPluginsDialogContext {
  builtins: readonly LauncherPluginEntry[];
  plugins: readonly LauncherPluginEntry[];
  loading: boolean;
  toggle: (entry: { title: string; address: string }) => void;
  close: () => void;
}

export type LauncherPluginsDialogItemId = "close";
export type LauncherPluginsDialogSectionId = "builtins" | "plugins";

const entryRow = (
  entry: LauncherPluginEntry,
  toggle: LauncherPluginsDialogContext["toggle"],
): DialogItem => ({
  kind: "note",
  id: `entry:${entry.address}`,
  label: entry.title,
  text: entry.address,
  tone: "muted",
  action: {
    kind: "button",
    id: `toggle:${entry.address}`,
    label: entry.pinned ? "제거" : "추가",
    primary: !entry.pinned,
    run: () => toggle({ title: entry.title, address: entry.address }),
  },
});

export const LAUNCHER_PLUGINS_DIALOG_SPECS: DialogSpecs<
  LauncherPluginsDialogItemId,
  LauncherPluginsDialogSectionId,
  LauncherPluginsDialogContext
> = {
  items: { close: (ctx) => closeButton(ctx.close) },
  sections: {
    builtins: (ctx) => ({
      id: "builtins",
      title: "기본 앱",
      items: ctx.builtins.map((entry) => entryRow(entry, ctx.toggle)),
    }),
    plugins: (ctx) => ({
      id: "plugins",
      title: "설치된 플러그인",
      items: ctx.plugins.map((entry) => entryRow(entry, ctx.toggle)),
      empty: ctx.loading ? "불러오는 중…" : "설치된 플러그인이 없습니다.",
    }),
  },
};

export interface LauncherRenameDialogContext {
  value: string;
  save: (title: string) => void;
  close: () => void;
}

export type LauncherRenameDialogItemId = "close";
export type LauncherRenameDialogSectionId = "rename";

export const LAUNCHER_RENAME_DIALOG_SPECS: DialogSpecs<
  LauncherRenameDialogItemId,
  LauncherRenameDialogSectionId,
  LauncherRenameDialogContext
> = {
  items: { close: (ctx) => closeButton(ctx.close) },
  sections: {
    rename: (ctx) => ({
      id: "rename",
      title: "아이콘 이름",
      items: [
        {
          kind: "text",
          id: "title",
          label: "표시 이름",
          value: ctx.value,
          placeholder: "표시할 이름",
          save: ctx.save,
        },
      ],
    }),
  },
};

export interface LauncherBackgroundDialogContext {
  value: string;
  save: (path: string) => void;
  browse: () => void;
  close: () => void;
}

export type LauncherBackgroundDialogItemId = "close" | "browse";
export type LauncherBackgroundDialogSectionId = "background";

export const LAUNCHER_BACKGROUND_DIALOG_SPECS: DialogSpecs<
  LauncherBackgroundDialogItemId,
  LauncherBackgroundDialogSectionId,
  LauncherBackgroundDialogContext
> = {
  items: {
    close: (ctx) => closeButton(ctx.close),
    browse: (ctx) => ({ kind: "button", id: "browse", label: "파일에서 찾기", run: ctx.browse }),
  },
  sections: {
    background: (ctx) => ({
      id: "background",
      title: "배경 이미지",
      items: [
        {
          kind: "note",
          id: "hint",
          tone: "muted",
          text: "이미지 파일 경로를 입력하거나, 파일 브라우저에서 이미지를 열어 홈 배경으로 설정할 수 있습니다.",
        },
        {
          kind: "text",
          id: "path",
          label: "이미지 경로",
          value: ctx.value,
          placeholder: "예: E:\\Pictures\\wallpaper.jpg",
          save: ctx.save,
        },
      ],
    }),
  },
};
