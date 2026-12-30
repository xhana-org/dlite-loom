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
  current: string | null;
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
    browse: (ctx) => ({ kind: "button", id: "browse", label: "탐색기 열기", primary: true, run: ctx.browse }),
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
          text: "원하는 사진 파일을 DliteLoom 탐색기에서 우클릭하거나 길게 터치해 ‘홈 배경으로 설정’을 선택하세요.",
        },
        ...(ctx.current
          ? [{
              kind: "note" as const,
              id: "current",
              label: "현재 배경",
              text: ctx.current,
              tone: "muted" as const,
            }]
          : []),
      ],
    }),
  },
};
