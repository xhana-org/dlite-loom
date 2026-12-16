import type { QuotaReport } from "../../../services/quota";
import { ERRORS, level, percent, resetTime, windowName } from "../../quotaFormat.ts";
import type { DialogButton, DialogSection } from "../dialog";
import { closeButton, type DialogSpecs } from "./shared.ts";

// ── 에이전트 사용량 ───────────────────────────────────────────────────────────

export interface QuotaDialogContext {
  /** 보일 에이전트만(quota/format visible). */
  reports: QuotaReport[];
  used: boolean;
  /** 다시 조회 중인 에이전트. 하나가 도는 동안 다른 조회 버튼은 잠긴다. */
  busy: string | null;
  choose: (used: boolean) => void;
  refresh: (agent: string) => void;
  close: () => void;
}
export type QuotaDialogItemId = "show-left" | "show-used" | "close";
export type QuotaDialogSectionId = "agents";

function agentSection(r: QuotaReport, ctx: QuotaDialogContext): DialogSection {
  const refresh: DialogButton = {
    kind: "button",
    id: "refresh",
    label: ctx.busy === r.agent ? "조회 중…" : "다시 조회",
    disabled: ctx.busy !== null,
    run: () => ctx.refresh(r.agent),
  };
  const head = {
    id: r.agent,
    title: r.name,
    actions: [refresh],
    aside: r.fetched_at
      ? `${new Date(r.fetched_at * 1000).toLocaleTimeString()} 조회`
      : undefined,
  };
  if (r.error)
    return {
      ...head,
      items: [{ kind: "note", id: "error", text: ERRORS[r.error] }],
    };
  if (!r.windows.length)
    return {
      ...head,
      items: [
        {
          kind: "note",
          id: "none",
          text: r.manual
            ? "다시 조회를 누르면 읽어요. 조회할 때마다 구글 쪽 쿼터가 갱신돼요."
            : "사용량 없음",
        },
      ],
    };
  return {
    ...head,
    items: r.windows.map((w) => ({
      kind: "meter",
      id: `${w.scope ?? ""}:${w.label}`,
      label: windowName(w),
      percent: percent(w, ctx.used),
      level: level(w),
      aside: resetTime(w)?.concat(" 초기화"),
    })),
  };
}

export const QUOTA_DIALOG_SPECS: DialogSpecs<
  QuotaDialogItemId,
  QuotaDialogSectionId,
  QuotaDialogContext
> = {
  items: {
    "show-left": (ctx) => ({
      kind: "button",
      id: "show-left",
      label: "남음",
      pressed: !ctx.used,
      run: () => ctx.choose(false),
    }),
    "show-used": (ctx) => ({
      kind: "button",
      id: "show-used",
      label: "사용됨",
      pressed: ctx.used,
      run: () => ctx.choose(true),
    }),
    close: (ctx) => closeButton(ctx.close),
  },
  sections: {
    agents: (ctx) => ctx.reports.map((r) => agentSection(r, ctx)),
  },
};
