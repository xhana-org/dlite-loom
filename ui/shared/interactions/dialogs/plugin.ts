import type { DialogSpecs } from "./shared.ts";

// ── 플러그인 승인 ─────────────────────────────────────────────────────────────

/** 이 컴퓨터에서 처음 보는 플러그인을 열거나 놓을 때. 플러그인마다 한 번이다. */
export interface PluginDialogContext {
  name: string;
  /** 실행할 스크립트가 있다. */
  runs: boolean;
  /** 이 플러그인의 검토를 이미 에이전트에게 맡겼다. */
  reviewed: boolean;
  /** 에이전트에게 검토를 맡긴다. 실행하지 않는다. */
  review: () => void;
  /** 이 플러그인을 쓴다. 다음부터는 묻지 않는다. */
  run: () => void;
  cancel: () => void;
}
export type PluginDialogItemId = "cancel" | "run" | "review";
export type PluginDialogSectionId = "why";

export const PLUGIN_DIALOG_SPECS: DialogSpecs<PluginDialogItemId, PluginDialogSectionId, PluginDialogContext> = {
  items: {
    cancel: (ctx) => ({ kind: "button", id: "cancel", label: "취소", run: ctx.cancel }),
    run: (ctx) => ({ kind: "button", id: "run", label: ctx.runs ? "실행" : "사용", primary: ctx.reviewed, run: ctx.run }),
    review: (ctx) => ({ kind: "button", id: "review", label: ctx.reviewed ? "다시 검토" : "검토하기 (권장)", primary: !ctx.reviewed, run: ctx.review }),
  },
  sections: {
    why: (ctx) => ({
      id: "why",
      title: ctx.name,
      items: ctx.reviewed
        ? [{ kind: "note", id: "why", text: "에이전트에게 검토를 맡긴 플러그인입니다. 검토 결과를 확인하세요." }]
        : [
          { kind: "note", id: "why", text: ctx.runs
            ? "새 플러그인입니다. 스크립트는 사용자 계정의 권한으로 돌고, 사용법은 에이전트가 읽습니다. 직접 만든 것이 아니라면 먼저 검토하세요."
            : "새 플러그인입니다. 사용법과 데이터는 에이전트가 읽습니다. 직접 만든 것이 아니라면 먼저 검토하세요." },
          { kind: "note", id: "after", tone: "muted", text: "이 플러그인은 다시 묻지 않으며, 수정한 내용은 바로 적용됩니다." },
        ],
    }),
  },
};
