import type { DialogSpecs } from "./shared.ts";

// ── 플러그인 승인 ─────────────────────────────────────────────────────────────

/** 이 컴퓨터에서 승인한 적 없는 코드나 에이전트용 글이 있는 플러그인을 열 때. */
export interface PluginDialogContext {
  name: string;
  /** 실행할 수집기가 있다. 없으면 에이전트용 글만 승인한다. */
  runs: boolean;
  /** 이 내용의 검토를 이미 에이전트에게 맡겼다. */
  reviewed: boolean;
  /** 에이전트에게 검토를 맡긴다. 실행하지 않는다. */
  review: () => void;
  /** 이 내용을 승인하고, 수집기가 있으면 실행한다. 다음부터는 묻지 않는다. */
  run: () => void;
  cancel: () => void;
}
export type PluginDialogItemId = "cancel" | "run" | "review";
export type PluginDialogSectionId = "why";

export const PLUGIN_DIALOG_SPECS: DialogSpecs<PluginDialogItemId, PluginDialogSectionId, PluginDialogContext> = {
  items: {
    cancel: (ctx) => ({ kind: "button", id: "cancel", label: "취소", run: ctx.cancel }),
    run: (ctx) => ({ kind: "button", id: "run", label: ctx.runs ? (ctx.reviewed ? "승인하고 실행" : "그냥 실행") : (ctx.reviewed ? "승인" : "그냥 승인"), primary: ctx.reviewed, run: ctx.run }),
    review: (ctx) => ({ kind: "button", id: "review", label: ctx.reviewed ? "다시 검토" : "검토하기 (권장)", primary: !ctx.reviewed, run: ctx.review }),
  },
  sections: {
    why: (ctx) => ({
      id: "why",
      title: ctx.name,
      items: ctx.reviewed
        ? [{ kind: "note", id: "why", text: "에이전트에게 검토를 맡긴 플러그인입니다. 검토 결과를 확인한 뒤 승인하세요." }]
        : !ctx.runs ? [
          { kind: "note", id: "why", text: "이 플러그인에 승인한 적 없는 사용법이나 데이터 주석이 있습니다. 에이전트가 지시로 읽는 글이므로 검토를 권장합니다. 승인하시겠습니까?" },
          { kind: "note", id: "after", tone: "muted", text: "승인한 내용은 기억하며, 플러그인이 바뀌면 다시 물을 수 있습니다." },
        ]
        : [
          { kind: "note", id: "why", text: "이 컴퓨터에서 처음 실행되는 플러그인으로 보입니다. 보안 및 시스템 위협 예방을 위해 반드시 코드 검토를 권장합니다. 실행하시겠습니까?" },
          { kind: "note", id: "after", tone: "muted", text: "한 번 실행하면 다음부터 자동으로 켜지며, 플러그인이 바뀌면 다시 물을 수 있습니다." },
        ],
    }),
  },
};
