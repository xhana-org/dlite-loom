import { closeButton, type DialogSpecs } from "./shared.ts";

// ── 프리뷰 홈 화면 다이얼로그(이름 변경 · 배경 설정) ─────────────────────────────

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
