import type { DialogSpecs } from "./shared.ts";

// ── preset 수정 완료 ────────────────────────────────────────────────────────────

/** 워크스페이스가 쓰고 있는 preset의 수정을 마칠 때. */
export interface FinishDialogContext {
  name: string;
  /** 그 preset을 쓰는 워크스페이스 수. */
  workspaces: number;
  /** 수정한 것을 그 preset에 덮어쓴다. */
  overwrite: () => void;
  /** 수정한 것으로 새 preset을 만들고 원래 것은 그대로 둔다. */
  create: () => void;
  cancel: () => void;
}
export type FinishDialogItemId = "cancel" | "create" | "overwrite";
export type FinishDialogSectionId = "ask";

export const FINISH_DIALOG_SPECS: DialogSpecs<FinishDialogItemId, FinishDialogSectionId, FinishDialogContext> = {
  items: {
    cancel: (ctx) => ({ kind: "button", id: "cancel", label: "계속 편집", run: ctx.cancel }),
    create: (ctx) => ({ kind: "button", id: "create", label: "아니요 (새로 생성)", run: ctx.create }),
    overwrite: (ctx) => ({ kind: "button", id: "overwrite", label: "예", primary: true, run: ctx.overwrite }),
  },
  sections: {
    ask: (ctx) => ({
      id: "ask",
      title: ctx.name,
      items: [
        { kind: "note", id: "ask", text: `현재 ${ctx.workspaces}개 워크스페이스에 적용되어 있습니다. 덮어쓸까요?` },
        { kind: "note", id: "after", tone: "muted", text: "덮어쓰면 열려 있는 세션에도 바로 적용됩니다. 새로 생성하면 원래 구성은 그대로 두고, 새 구성은 아무 데도 적용되지 않은 채로 열립니다." },
      ],
    }),
  },
};
