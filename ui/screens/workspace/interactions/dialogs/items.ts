import type { QuotaReport } from "../../../../services/quota";
import type { SettingKey, SettingRule, SettingValues } from "../../../../services/settings";
import { ERRORS, level, percent, resetTime, windowName } from "../../quota/format.ts";
import { GROUPS, type Row } from "../../settings/catalog.ts";
import type { DialogButton, DialogItem, DialogSection } from "../dialog";

// 로직부 — 칸·섹션 정의와 그 판정에 필요한 문맥. 목록(어느 다이얼로그에 뭐가 서는지)은 index.ts.
//
// 규칙 셋:
// - 정의는 문맥만 읽는 순수 함수다. 신호·저장·호출은 다이얼로그를 여는 자리가 문맥에 담아 넘긴다.
// - `run`·`pick`·`save`는 한 줄이다. 핸들러를 하나 부른다. 두 단계 이상이면 여는 자리로 내린다.
// - null을 내면 그 칸(섹션)은 이번 조립에서 빠진다. 섹션 정의는 여러 섹션을 한꺼번에 낼 수 있다.

/** 칸 정의 사전과 섹션 정의 사전. status는 제목 옆 상태 글. */
export interface DialogSpecs<Item extends string, Section extends string, Ctx> {
  items: Record<Item, (ctx: Ctx) => DialogItem | null>;
  sections: Record<Section, (ctx: Ctx) => DialogSection | DialogSection[] | null>;
  status?: (ctx: Ctx) => string | undefined;
}

// ── 공용 칸 ───────────────────────────────────────────────────────────────────

const closeButton = (close: () => void): DialogButton => ({ kind: "button", id: "close", label: "닫기", run: close });

/** 입력한 수 — 범위 안의 정수가 아니면 null. 숫자 칸(count)의 판정이고 껍데기가 쓴다. */
export function parseCount(text: string, rule: { min: number; max: number }): number | null {
  const trimmed = text.trim().replaceAll(",", "");
  if (!/^\d+$/.test(trimmed)) return null;
  const value = Number(trimmed);
  return value >= rule.min && value <= rule.max ? value : null;
}

// ── 설정 ──────────────────────────────────────────────────────────────────────

/** 설정 창 문맥 — 값·한도는 백엔드(core/policy) 것이다. */
export interface SettingsDialogContext {
  values: SettingValues;
  /** 키별 한도와 기본값. 앱 밖(브라우저 미리보기)이나 읽기 전에는 비어 있다. */
  rules: SettingRule[];
  problem: "FORMAT" | "READ" | null;
  native: boolean;
  /** 마지막 저장 실패 글(없으면 ""). */
  failure: string;
  save: (key: SettingKey, value: number | boolean) => void;
  close: () => void;
}
export type SettingsDialogItemId = "close" | "problem";
export type SettingsDialogSectionId = "groups";

const PROBLEMS = {
  FORMAT: "settings.json 형식이 깨져 있어 기본값을 보여줘요. 하나라도 바꾸면 새 파일로 저장해요.",
  READ: "settings.json을 읽지 못해 기본값을 보여줘요. 하나라도 바꾸면 새로 저장해요.",
} as const;

function settingItem(row: Row, ctx: SettingsDialogContext): DialogItem {
  const rule = ctx.rules.find((r) => r.key === row.key);
  if (!rule)
    return { kind: "note", id: row.key, label: row.label, hint: row.hint, text: ctx.native ? "불러오는 중…" : "앱에서 열면 바꿀 수 있어요" };
  if (rule.kind === "count")
    return {
      kind: "count", id: row.key, label: row.label, hint: row.hint, unit: row.unit,
      min: rule.min, max: rule.max, fallback: rule.default,
      value: ctx.values[row.key] as number, save: (value) => ctx.save(row.key, value),
    };
  const [off, on] = row.choices ?? ["끔", "켬"];
  return {
    kind: "choice", id: row.key, label: row.label, hint: row.hint,
    options: [{ value: "off", label: off }, { value: "on", label: on }],
    value: ctx.values[row.key] ? "on" : "off", pick: (value) => ctx.save(row.key, value === "on"),
  };
}

export const SETTINGS_DIALOG_SPECS: DialogSpecs<SettingsDialogItemId, SettingsDialogSectionId, SettingsDialogContext> = {
  items: {
    close: (ctx) => closeButton(ctx.close),
    problem: (ctx) => (ctx.problem ? { kind: "note", id: "problem", tone: "warn", text: PROBLEMS[ctx.problem] } : null),
  },
  sections: {
    groups: (ctx) => GROUPS.map((group) => ({ id: group.id, title: group.title, items: group.rows.map((row) => settingItem(row, ctx)) })),
  },
  status: (ctx) => ctx.failure || undefined,
};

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
    kind: "button", id: "refresh", label: ctx.busy === r.agent ? "조회 중…" : "다시 조회",
    disabled: ctx.busy !== null, run: () => ctx.refresh(r.agent),
  };
  const head = { id: r.agent, title: r.name, actions: [refresh],
    aside: r.fetched_at ? `${new Date(r.fetched_at * 1000).toLocaleTimeString()} 조회` : undefined };
  if (r.error) return { ...head, items: [{ kind: "note", id: "error", text: ERRORS[r.error] }] };
  if (!r.windows.length)
    return { ...head, items: [{ kind: "note", id: "none",
      text: r.manual ? "다시 조회를 누르면 읽어요. 조회할 때마다 구글 쪽 쿼터가 갱신돼요." : "사용량 없음" }] };
  return { ...head, items: r.windows.map((w) => ({
    kind: "meter", id: `${w.scope ?? ""}:${w.label}`, label: windowName(w),
    percent: percent(w, ctx.used), level: level(w), aside: resetTime(w)?.concat(" 초기화"),
  })) };
}

export const QUOTA_DIALOG_SPECS: DialogSpecs<QuotaDialogItemId, QuotaDialogSectionId, QuotaDialogContext> = {
  items: {
    "show-left": (ctx) => ({ kind: "button", id: "show-left", label: "남음", pressed: !ctx.used, run: () => ctx.choose(false) }),
    "show-used": (ctx) => ({ kind: "button", id: "show-used", label: "사용됨", pressed: ctx.used, run: () => ctx.choose(true) }),
    close: (ctx) => closeButton(ctx.close),
  },
  sections: {
    agents: (ctx) => ctx.reports.map((r) => agentSection(r, ctx)),
  },
};
