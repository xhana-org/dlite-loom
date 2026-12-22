import type { QuotaReport } from "../../../services/quota";
import { accountParts } from "../../accounts.ts";
import { ERRORS, level, percent, resetTime, windowName } from "../../quotaFormat.ts";
import type { DialogButton, DialogSection } from "../dialog";
import { closeButton, type DialogSpecs } from "./shared.ts";

// ── 에이전트 사용량 ───────────────────────────────────────────────────────────

export interface QuotaDialogContext {
  /** 보일 에이전트만(quota/format visible). */
  reports: QuotaReport[];
  /** 계정 키를 보이는 이름으로. */
  label: (account: string) => string;
  used: boolean;
  /** 다시 조회 중인 에이전트("*"는 전체). 하나가 도는 동안 다른 조회 버튼은 잠긴다. */
  busy: string | null;
  /** 초기화 알림을 받기로 한 시각(Unix 초) 집합. 호스트(push)가 가진 목록. */
  alerts?: ReadonlySet<number>;
  /** 디바운스 안내 등 상단 경고 배너 글. */
  notice?: string;
  choose: (used: boolean) => void;
  /** 계정 키로 하나만 다시 조회. */
  refresh: (account: string) => void;
  refreshAll: () => void;
  toggleAlert?: (resetsAt: number) => void;
  reorder?: (order: string[]) => void;
  close: () => void;
}
export type QuotaDialogItemId = "refresh-all" | "display-mode" | "close" | "notice";
export type QuotaDialogSectionId = "agents";

function agentSection(r: QuotaReport, ctx: QuotaDialogContext): DialogSection {
  const refresh: DialogButton = {
    kind: "button",
    id: "refresh",
    icon: "refresh",
    label: ctx.busy === r.account ? "조회 중…" : "다시 조회",
    disabled: ctx.busy !== null,
    spinning: ctx.busy === r.account,
    run: () => ctx.refresh(r.account),
  };
  const head = {
    id: r.account,
    title: ctx.label(r.account),
    provider: accountParts(r.account).agent,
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
    items: r.windows.map((w) => {
      const remaining = Math.round(100 - w.used_pct);
      const aside = resetTime(w) ?? (remaining >= 100 ? "사용 가능" : undefined);
      const resetsAt = w.resets_at;
      const alertOn = resetsAt !== null && (ctx.alerts?.has(resetsAt) ?? false);
      const lowQuota = 100 - w.used_pct < 15;
      return {
        kind: "meter",
        id: `${w.scope ?? ""}:${w.label}`,
        label: windowName(w),
        percent: percent(w, ctx.used),
        level: level(w),
        aside,
        // 초기화 시각을 모르는 창은 알릴 때가 없다.
        action: resetsAt === null ? undefined : {
          kind: "button",
          id: `notify:${w.scope ?? ""}:${w.label}`,
          icon: "notify",
          label: alertOn ? "초기화 알림 끄기" : "초기화 알림 받기",
          pressed: alertOn,
          tone: lowQuota ? "emphasis" : undefined,
          run: () => ctx.toggleAlert?.(resetsAt),
        },
      };
    }),
  };
}

export const QUOTA_DIALOG_SPECS: DialogSpecs<
  QuotaDialogItemId,
  QuotaDialogSectionId,
  QuotaDialogContext
> = {
  items: {
    "refresh-all": (ctx) => ({
      kind: "button",
      id: "refresh-all",
      icon: "refresh",
      label: ctx.busy === "*" ? "전체 조회 중…" : "전체 다시 조회",
      disabled: ctx.busy !== null,
      spinning: ctx.busy === "*",
      run: ctx.refreshAll,
    }),
    "display-mode": (ctx) => ({
      kind: "choice",
      id: "display-mode",
      label: "표시 방식",
      inline: true,
      options: [
        { value: "left", label: "남음" },
        { value: "used", label: "사용됨" },
      ],
      value: ctx.used ? "used" : "left",
      pick: (value) => ctx.choose(value === "used"),
    }),
    close: (ctx) => closeButton(ctx.close),
    notice: (ctx) =>
      ctx.notice
        ? { kind: "note", id: "notice", tone: "warn", text: ctx.notice }
        : null,
  },
  sections: {
    agents: (ctx) => ctx.reports.map((r) => agentSection(r, ctx)),
  },
  reorderSections: (ctx) => ctx.reorder,
};
