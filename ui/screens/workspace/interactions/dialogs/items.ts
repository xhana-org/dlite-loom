import type { Project, Provider as CatalogProvider } from "../../../../services/bake";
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

// ── 새 채팅 ───────────────────────────────────────────────────────────────────

/** 새 채팅이 시작할 에이전트 — 터미널의 Choice와 같은 모양(빈 effort는 CLI 기본). */
export interface ChatModel { provider: string; model: string; effort: string; when?: string }
/** 프로젝트의 역할 하나. key는 bake가 라우팅에 쓰는 이름(키가 비면 노드 이름). */
export interface ChatRole { key: string; name: string; models: ChatModel[] }

/** 단독 세션. 새 채팅은 역할과 같은 모양(`role: standalone`)으로 보내 에이전트가 묻지 않고 시작한다. 이 키의 역할 노드는 목록에서 빠진다. */
export const STANDALONE = "standalone";

/** 그래프의 역할 노드들과, 각 역할 아래 모델 노드에서 켠 모델. 같은 키는 처음 것만. */
export function chatRoles(project: Pick<Project, "nodes">): ChatRole[] {
  const roles: ChatRole[] = [];
  for (const node of project.nodes) {
    if (node.kind !== "Role") continue;
    const key = node.key?.trim() || node.name.trim();
    if (!key || key === STANDALONE || roles.some((role) => role.key === key)) continue;
    const models = (node.docked ?? [])
      .map((id) => project.nodes.find((n) => n.id === id))
      .filter((n) => n?.kind === "Model")
      .flatMap((n) => n?.choices ?? [])
      .filter((c) => !c.off && c.provider && c.model)
      .map((c) => ({ provider: c.provider, model: c.model, effort: c.effort ?? "", when: c.when }));
    roles.push({ key, name: node.name.trim() || key, models });
  }
  return roles;
}

/** 모델 노드들이 함께 쓰는 모델 정의를 provider · model · effort 한 줄씩 펼친 것. */
export function catalogModels(catalog: readonly CatalogProvider[]): ChatModel[] {
  return catalog.flatMap((p) => p.models.flatMap((m) =>
    m.efforts.length
      ? m.efforts.map((e) => ({ provider: p.name, model: m.name, effort: e.name, when: e.when ?? m.when }))
      : [{ provider: p.name, model: m.name, effort: "", when: m.when }]));
}

export const modelKey = (m: ChatModel) => [m.provider, m.model, m.effort].join("\t");
const modelLabel = (m: ChatModel) => [m.provider, m.model, m.effort].filter(Boolean).join(" · ");

export interface NewChatDialogContext {
  roles: ChatRole[];
  /** 모델 노드가 없는 역할과 단독 채팅이 고르는 목록(프로젝트 모델 정의). */
  catalog: ChatModel[];
  /** 고른 역할 키(STANDALONE이면 단독). */
  role: string;
  /** 고른 모델의 modelKey. 목록에 없으면 첫 항목. */
  model: string;
  /** 셸 프롬프트가 보여 에이전트를 칠 수 있다. */
  ready: boolean;
  busy: boolean;
  failure: string;
  pickRole: (key: string) => void;
  pickModel: (key: string) => void;
  create: (model: ChatModel, role: string) => void;
  close: () => void;
}
export type NewChatDialogItemId = "role" | "model" | "role-note" | "not-ready" | "cancel" | "create";
export type NewChatDialogSectionId = "start";

const roleOf = (ctx: NewChatDialogContext) => ctx.roles.find((r) => r.key === ctx.role);
/** 고른 역할이 쓸 모델 목록: 역할의 모델 노드가 켠 것, 없으면 프로젝트 모델 정의 전체. */
export function modelsFor(ctx: Pick<NewChatDialogContext, "roles" | "catalog" | "role">) {
  const role = ctx.roles.find((r) => r.key === ctx.role);
  return role?.models.length ? role.models : ctx.catalog;
}
/** 지금 고른 모델(목록에 없으면 첫 항목). */
export const pickedModel = (ctx: NewChatDialogContext) => {
  const models = modelsFor(ctx);
  return models.find((m) => modelKey(m) === ctx.model) ?? models[0] ?? null;
};

const NEW_CHAT_ITEMS: Record<NewChatDialogItemId, (ctx: NewChatDialogContext) => DialogItem | null> = {
  role: (ctx) => ({
    kind: "select", id: "role", label: "역할",
    options: [
      { value: STANDALONE, label: "단독", hint: `첫 입력에 role: ${STANDALONE} 줄을 넣어 스킬 없이 단독 세션으로 시작해요.` },
      ...ctx.roles.map((r) => ({ value: r.key, label: r.name === r.key ? r.name : `${r.name} (${r.key})`,
        hint: `첫 입력에 role: ${r.key} 줄을 넣어 이 역할로 시작해요.` })),
    ],
    value: roleOf(ctx) ? ctx.role : STANDALONE, pick: (key) => ctx.pickRole(key),
  }),
  model: (ctx) => {
    const models = modelsFor(ctx), picked = pickedModel(ctx);
    if (!picked) return { kind: "note", id: "model", label: "모델", text: "모델 노드나 모델 정의에 모델이 없어요", tone: "danger" };
    return {
      kind: "select", id: "model", label: "모델",
      options: models.map((m) => ({ value: modelKey(m), label: modelLabel(m), hint: m.when })),
      value: modelKey(picked), pick: (key) => ctx.pickModel(key),
    };
  },
  "role-note": (ctx) => {
    const role = roleOf(ctx);
    return role && !role.models.length
      ? { kind: "note", id: "role-note", text: "이 역할 아래 모델 노드에 켠 모델이 없어 프로젝트 모델 정의 전체를 보여줘요." }
      : null;
  },
  "not-ready": (ctx) => (ctx.ready ? null
    : { kind: "note", id: "not-ready", tone: "warn", text: "셸 프롬프트가 보일 때 시작할 수 있어요. 실행 중인 명령이 끝나길 기다려 주세요." }),
  cancel: (ctx) => ({ kind: "button", id: "cancel", label: "취소", run: ctx.close }),
  create: (ctx) => {
    const picked = pickedModel(ctx);
    return { kind: "button", id: "create", label: ctx.busy ? "시작 중…" : "만들기", primary: true,
      disabled: !ctx.ready || ctx.busy || !picked, run: () => picked && ctx.create(picked, roleOf(ctx) ? ctx.role : STANDALONE) };
  },
};

export const NEW_CHAT_DIALOG_SPECS: DialogSpecs<NewChatDialogItemId, NewChatDialogSectionId, NewChatDialogContext> = {
  items: NEW_CHAT_ITEMS,
  sections: {
    start: (ctx) => ({ id: "start", title: "시작",
      items: (["role", "model", "role-note"] as const).map((id) => NEW_CHAT_ITEMS[id](ctx)).filter((i): i is DialogItem => i !== null) }),
  },
  status: (ctx) => ctx.failure || undefined,
};
