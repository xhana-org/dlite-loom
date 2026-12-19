import type { SettingKey, SettingRule, SettingValues } from "../../../services/settings";
import { GROUPS, NOTIFICATION_ROWS, type Row } from "../../settingsCatalog.ts";
import type { DialogItem } from "../dialog";
import { closeButton, type DialogSpecs } from "./shared.ts";

// ── 설정 ──────────────────────────────────────────────────────────────────────

/** 설정 창 문맥 — 값·한도는 백엔드(core/policy) 것이다. */
export interface SettingsDialogContext {
  values: SettingValues;
  /** 키별 한도와 기본값. 앱 밖(브라우저 미리보기)이나 읽기 전에는 비어 있다. */
  rules: SettingRule[];
  problem: "FORMAT" | "READ" | null;
  /** 마지막 저장 실패 글(없으면 ""). */
  failure: string;
  /** 에이전트별 값은 바꾸는 에이전트만 담는다({ antigravity: "auto" }). */
  save: (key: SettingKey, value: number | boolean | string | Record<string, string>) => void;
  /** 권한 모드를 고를 에이전트들(설치된 것). */
  agents: AgentModes[];
  /** 실행 위치를 고를 에이전트들(전부)과 이 컴퓨터가 띄울 수 있는 실행 위치 키. */
  runtimes: AgentRuntimes;
  notify: NotifyContext;
  /** 이 기기의 홈 화면 앱(데스크톱 창이면 null). */
  app: AppInstallContext | null;
  close: () => void;
}

/** 모바일 섹션의 앱 설치 칸 문맥. installed = 홈 화면 앱으로 열림, prompt = 브라우저 설치 창, steps = 따라 할 순서. */
export interface AppInstallContext {
  way: "installed" | "prompt" | "steps";
  steps: readonly string[];
  install: () => void;
}

function appItems(app: AppInstallContext): DialogItem[] {
  if (app.way === "installed")
    return [
      {
        kind: "note",
        id: "app",
        label: "앱",
        text: "홈 화면 앱으로 열려 있어요.",
      },
    ];
  if (app.way === "prompt")
    return [
      {
        kind: "button",
        id: "app",
        label: "홈 화면에 추가",
        primary: true,
        run: app.install,
        title: "이 기기에 DliteLoom 앱을 설치해요.",
      },
    ];
  return [
    {
      kind: "note",
      id: "app",
      label: "홈 화면에 추가",
      text: "아래 순서로 이 기기에 앱을 설치할 수 있어요. 이미 설치했다면 홈 화면의 DliteLoom 아이콘으로 여세요.",
    },
    ...app.steps.map(
      (step, i): DialogItem => ({
        kind: "note",
        id: `app-step-${i}`,
        text: `${i + 1}. ${step}`,
      }),
    ),
  ];
}
export type SettingsDialogItemId = "close" | "problem";
export type SettingsDialogSectionId = "groups" | "runtimes" | "agents" | "mobile" | "notify";

/** 에이전트들과, 이 컴퓨터가 에이전트를 띄울 수 있는 실행 위치(계약의 키, 하나뿐이면 고를 것이 없다). */
export interface AgentRuntimes {
  agents: readonly { key: string; name: string }[];
  offered: readonly string[];
}

const RUNTIME = "agents.runtime";
/** 실행 위치 키의 이름. 모르는 키는 키 그대로. */
const RUNTIME_LABELS: Record<string, string> = { native: "이 컴퓨터", wsl: "WSL" };

/** 에이전트마다 어댑터가 실행될 곳. 선택지는 이 컴퓨터가 띄울 수 있는 것만, 맨 앞이 기본(native). */
function runtimeItems(ctx: SettingsDialogContext): DialogItem[] {
  if (ctx.runtimes.offered.length < 2 || !ctx.rules.some((r) => r.key === RUNTIME)) return [];
  const picked = ctx.values[RUNTIME] ?? {};
  const native = ctx.runtimes.offered[0] ?? "";
  return ctx.runtimes.agents.map((agent): DialogItem => ({
    kind: "choice",
    id: `${RUNTIME}.${agent.key}`,
    label: agent.name,
    options: ctx.runtimes.offered.map((value) => ({ value, label: RUNTIME_LABELS[value] ?? value })),
    value: picked[agent.key] || native,
    pick: (next) => ctx.save(RUNTIME, { [agent.key]: next === native ? "" : next }),
  }));
}

/** 한 에이전트와, 그 세션이 마지막으로 알려 준 `mode` 옵션의 선택지(아직 모르면 빈 목록). */
export interface AgentModes {
  key: string;
  name: string;
  modes: readonly { value: string; name: string; description?: string }[];
}

const PERMISSION_MODE = "agents.permissionMode";

/** 에이전트마다 세션이 열릴 때 들어갈 권한 모드. 선택지는 에이전트가 알려 준 것 그대로, 맨 앞은 에이전트 기본값(""). */
function agentModeItems(ctx: SettingsDialogContext): DialogItem[] {
  if (!ctx.rules.some((r) => r.key === PERMISSION_MODE)) return [];
  const picked = ctx.values[PERMISSION_MODE] ?? {};
  return ctx.agents.map((agent): DialogItem => {
    const value = picked[agent.key] ?? "";
    const options = [
      { value: "", label: "에이전트 기본값", hint: "에이전트가 스스로 시작하는 모드 그대로" },
      ...agent.modes.map((m) => ({ value: m.value, label: m.name, hint: m.description })),
    ];
    // 아직 세션을 연 적 없어 선택지를 모르는 값도 지금 값으로 보인다.
    if (!options.some((o) => o.value === value)) options.push({ value, label: value, hint: undefined });
    return {
      kind: "select",
      id: `${PERMISSION_MODE}.${agent.key}`,
      label: agent.name,
      hint: agent.modes.length ? "세션이 열릴 때 이 모드로 시작" : "세션을 한 번 열면 이 에이전트의 모드를 고를 수 있어요",
      options,
      value,
      pick: (next) => ctx.save(PERMISSION_MODE, { [agent.key]: next }),
    };
  });
}

/** 알림 칸 문맥. */
export interface NotifyContext {
  /** 데스크톱 창이면 시험 알림이 연결된 모든 기기로 간다. */
  desktop: boolean;
  /** 이 화면에서 받을 수 있는지. */
  support: "ok" | "unsupported" | "denied";
  /** 이 기기가 받고 있는지(모르면 null). */
  subscribed: boolean | null;
  busy: boolean;
  /** 마지막 동작의 결과 글(없으면 ""). */
  result: string;
  toggle: (on: boolean) => void;
  test: () => void;
}

function notifyItems(n: NotifyContext): DialogItem[] {
  const items: DialogItem[] = [];
  if (n.support === "ok")
    items.push({
      kind: "choice",
      id: "notify-here",
      label: "현재 기기에서 알림 활성화",
      hint: "활성화할 디바이스에서 알림을 허용해주세요",
      options: [
        { value: "off", label: "끔" },
        { value: "on", label: "켬" },
      ],
      value: n.subscribed ? "on" : "off",
      pick: (value) => n.toggle(value === "on"),
    });
  else if (!n.desktop)
    items.push({
      kind: "note",
      id: "notify-here",
      label: "현재 기기에서 알림 활성화",
      tone: "muted",
      text:
        n.support === "denied"
          ? "알림이 차단돼 있어요. 홈 화면의 앱 아이콘을 길게 눌러 앱 정보 → 알림에서 허용한 뒤 다시 열어 주세요(브라우저에서 열었다면 브라우저의 사이트 설정에서)."
          : "이 브라우저에서는 알림을 받을 수 없어요. iPhone·iPad는 홈 화면에 추가한 앱으로 열어 주세요.",
    });
  items.push({
    kind: "button",
    id: "notify-test",
    label: n.busy ? "보내는 중…" : "테스트 알림 전송",
    disabled: n.busy,
    run: n.test,
    title: n.desktop
      ? "알림을 켠 모든 기기로 시험 알림을 보내요."
      : "이 기기로 시험 알림을 보내요.",
  });
  if (n.result)
    items.push({ kind: "note", id: "notify-result", text: n.result });
  return items;
}

const PROBLEMS = {
  FORMAT:
    "settings.json 형식이 깨져 있어 기본값을 보여줘요. 하나라도 바꾸면 새 파일로 저장해요.",
  READ: "settings.json을 읽지 못해 기본값을 보여줘요. 하나라도 바꾸면 새로 저장해요.",
} as const;

function settingItem(row: Row, ctx: SettingsDialogContext): DialogItem {
  const rule = ctx.rules.find((r) => r.key === row.key);
  if (!rule)
    return {
      kind: "note",
      id: row.key,
      label: row.label,
      hint: row.hint,
      text: "불러오는 중…",
    };
  if (rule.kind === "count" && row.steps)
    return {
      kind: "choice",
      id: row.key,
      label: row.label,
      hint: row.hint,
      options: row.steps.map((label, i) => ({ value: String(rule.min + i), label })),
      value: String(ctx.values[row.key]),
      pick: (value) => ctx.save(row.key, Number(value)),
    };
  if (rule.kind === "count" && row.time)
    return {
      kind: "time",
      id: row.key,
      label: row.label,
      hint: row.hint,
      fallback: rule.default,
      value: ctx.values[row.key] as number,
      save: (value) => ctx.save(row.key, value),
    };
  if (rule.kind === "count")
    return {
      kind: "count",
      id: row.key,
      label: row.label,
      hint: row.hint,
      unit: row.unit,
      min: rule.min,
      max: rule.max,
      fallback: rule.default,
      value: ctx.values[row.key] as number,
      save: (value) => ctx.save(row.key, value),
    };
  if (rule.kind === "choice")
    return {
      kind: "choice",
      id: row.key,
      label: row.label,
      hint: row.hint,
      options: rule.choices.map((value, i) => ({ value, label: row.choices?.[i] ?? value })),
      value: String(ctx.values[row.key]),
      pick: (value) => ctx.save(row.key, value),
    };
  const [off = "끔", on = "켬"] = row.choices ?? [];
  return {
    kind: "choice",
    id: row.key,
    label: row.label,
    hint: row.hint,
    options: [
      { value: "off", label: off },
      { value: "on", label: on },
    ],
    value: ctx.values[row.key] ? "on" : "off",
    pick: (value) => ctx.save(row.key, value === "on"),
  };
}

export const SETTINGS_DIALOG_SPECS: DialogSpecs<
  SettingsDialogItemId,
  SettingsDialogSectionId,
  SettingsDialogContext
> = {
  items: {
    close: (ctx) => closeButton(ctx.close),
    problem: (ctx) =>
      ctx.problem
        ? {
            kind: "note",
            id: "problem",
            tone: "warn",
            text: PROBLEMS[ctx.problem],
          }
        : null,
  },
  sections: {
    groups: (ctx) =>
      GROUPS.map((group) => ({
        id: group.id,
        title: group.title,
        icon: group.icon,
        items: group.rows
          .filter((row) => {
            if (
              (row.key === "usage.activePollMinutes" || row.key === "usage.idlePollMinutes") &&
              !ctx.values["usage.autoPoll"]
            ) {
              return false;
            }
            return true;
          })
          .map((row) => settingItem(row, ctx)),
      })),
    runtimes: (ctx) => ({ id: "runtimes", title: "에이전트 실행 위치", icon: "agent", items: runtimeItems(ctx) }),
    agents: (ctx) => ({ id: "agents", title: "에이전트 권한", icon: "agent", items: agentModeItems(ctx) }),
    mobile: (ctx) =>
      ctx.app
        ? { id: "mobile", title: "모바일", icon: "mobile", items: appItems(ctx.app) }
        : null,
    notify: (ctx) => ({
      id: "notify",
      title: "알림",
      icon: "notify",
      items: [
        ...notifyItems(ctx.notify),
        ...NOTIFICATION_ROWS
          .filter((row) => {
            if (!ctx.rules.some((r) => r.key === row.key)) return false;
            if ((row.key === "notifications.quietStart" || row.key === "notifications.quietEnd") && !ctx.values["notifications.quietHours"]) {
              return false;
            }
            return true;
          })
          .map((row) => settingItem(row, ctx)),
      ],
    }),
  },
  status: (ctx) => ctx.failure || undefined,
};
