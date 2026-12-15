import type { QuotaReport } from "../../../services/quota";
import type {
  EasyLink,
  RemoteCode,
  RemoteDevice,
  RemoteRequest,
  RemoteView,
} from "../../../services/remote";
import type { Scope } from "../../../services/host";
import type {
  SettingKey,
  SettingRule,
  SettingValues,
} from "../../../services/settings";
import {
  ERRORS,
  level,
  percent,
  resetTime,
  windowName,
} from "../../../shell/footer/format.ts";
import { GROUPS, type Row } from "../../../screens/settings/catalog.ts";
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
  sections: Record<
    Section,
    (ctx: Ctx) => DialogSection | DialogSection[] | null
  >;
  status?: (ctx: Ctx) => string | undefined;
}

// ── 공용 칸 ───────────────────────────────────────────────────────────────────

const closeButton = (close: () => void): DialogButton => ({
  kind: "button",
  id: "close",
  label: "닫기",
  icon: "close",
  run: close,
});

/** 입력한 수 — 범위 안의 정수가 아니면 null. 숫자 칸(count)의 판정이고 껍데기가 쓴다. */
export function parseCount(
  text: string,
  rule: { min: number; max: number },
): number | null {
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
  /** 마지막 저장 실패 글(없으면 ""). */
  failure: string;
  save: (key: SettingKey, value: number | boolean) => void;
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
export type SettingsDialogSectionId = "groups" | "mobile" | "notify";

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
  const [off, on] = row.choices ?? ["끔", "켬"];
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
        items: group.rows.map((row) => settingItem(row, ctx)),
      })),
    mobile: (ctx) =>
      ctx.app
        ? { id: "mobile", title: "모바일", icon: "mobile", items: appItems(ctx.app) }
        : null,
    notify: (ctx) => ({
      id: "notify",
      title: "알림",
      icon: "notify",
      items: notifyItems(ctx.notify),
    }),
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

// ── 원격 접근 ─────────────────────────────────────────────────────────────────

/** 원격 접근 창(타이틀바, 데스크톱에서만). 값은 모두 호스트(modules/remote_access) 것이다. */
export interface RemoteDialogContext {
  view: RemoteView | null;
  code: RemoteCode | null;
  requests: RemoteRequest[];
  devices: RemoteDevice[];
  /** 요청마다 고른 권한(고르기 전엔 view). */
  chosen: Record<string, Scope>;
  /** 켜고 끄는 중. */
  busy: boolean;
  /** Easy Connect의 일회용 QR 링크(받은 뒤). */
  easyLink: EasyLink | null;
  toggleEasy: (on: boolean) => void;
  newEasyLink: () => void;
  /** Easy Connect 웹 앱 주소(빈 글이면 이 빌드의 기본 주소로). */
  saveSite: (site: string) => void;
  failure: string;
  now: number;
  toggle: (on: boolean) => void;
  /** Copies the page the user must open to allow serving. */
  copy: (text: string) => void;
  newCode: () => void;
  choose: (request: string, scope: Scope) => void;
  approve: (request: string) => void;
  deny: (request: string) => void;
  /** 등록된 기기의 권한을 바꾼다(연결돼 있으면 바로 다시 로그인). */
  setScope: (device: string, scope: Scope) => void;
  revoke: (device: string) => void;
  close: () => void;
}
export type RemoteDialogItemId = "close" | "problem" | "copy-link";
export type RemoteDialogSectionId =
  | "easy"
  | "access"
  | "address"
  | "code"
  | "requests"
  | "devices";

export const SCOPES: readonly { value: Scope; label: string; hint: string }[] =
  [
    { value: "view", label: "조회 전용", hint: "화면과 진행 상황을 조회만 할 수 있습니다." },
    {
      value: "manage",
      label: "완전 권한",
      hint: "PC 폴더 탐색, 터미널 입력, 저장 및 설정 변경을 허용합니다. 기기 관리는 PC에서만 가능합니다.",
    },
  ];
const scopeName = (scope: Scope) =>
  SCOPES.find((s) => s.value === scope)?.label ?? scope;

const SERVE = (port: number) =>
  `tailscale serve --bg --https=443 http://127.0.0.1:${port}`;
/** 자동 설정이 안 될 때의 수동 안내. 사용자 설정은 건드리지 않았다는 점을 함께 알린다. */
export function exposeProblem(
  problem: string,
  port: number,
  detail?: string | null,
): string {
  switch (problem) {
    case "MISSING":
      return "Tailscale을 찾지 못했어요. Tailscale을 설치하고 로그인한 뒤 다시 켜 주세요.";
    case "STOPPED":
      return "Tailscale이 꺼져 있거나 로그인되지 않았어요. Tailscale을 켜고 로그인한 뒤 다시 켜 주세요.";
    case "NO_HTTPS":
      return "tailnet에서 HTTPS 인증서가 꺼져 있어요. Tailscale 관리 콘솔의 DNS 설정에서 MagicDNS와 HTTPS Certificates를 켠 뒤 다시 켜 주세요.";
    case "TAKEN":
      return `이 컴퓨터의 Tailscale Serve 443 포트를 다른 설정이 쓰고 있어 그대로 두었어요. 정리한 뒤 다시 켜거나 직접 실행하세요: ${SERVE(port)}`;
    case "CONSENT":
      return `tailnet에서 이 컴퓨터의 Serve(HTTPS) 사용을 아직 허용하지 않았어요. 아래 링크를 브라우저로 열어 허용한 뒤 다시 켜 주세요: ${detail ?? ""}`;
    case "PUBLIC":
      return "443 포트가 Funnel(공개 인터넷)로 열려 있어 그대로 두었어요. 공개 노출은 지원하지 않아요. Funnel을 끈 뒤 다시 켜 주세요.";
    default:
      return `Tailscale 설정에 실패했어요${detail ? `(${detail})` : ""}. 직접 실행해 보세요: ${SERVE(port)}`;
  }
}

const ago = (ms: number, now: number) => {
  const minutes = Math.max(0, Math.round((now - ms) / 60000));
  if (minutes < 60) return minutes < 1 ? "방금" : `${minutes}분 전`;
  const hours = Math.round(minutes / 60);
  return hours < 48 ? `${hours}시간 전` : `${Math.round(hours / 24)}일 전`;
};

export const REMOTE_DIALOG_SPECS: DialogSpecs<
  RemoteDialogItemId,
  RemoteDialogSectionId,
  RemoteDialogContext
> = {
  items: {
    close: (ctx) => closeButton(ctx.close),
    "copy-link": (ctx) => {
      const status = ctx.view?.status;
      return status?.problem === "CONSENT" && status.detail
        ? {
            kind: "button",
            id: "copy-link",
            label: "허용 링크 복사",
            run: () => ctx.copy(status.detail!),
          }
        : null;
    },
    problem: (ctx) => {
      const status = ctx.view?.status;
      return status?.problem
        ? {
            kind: "note",
            id: "problem",
            tone: "warn",
            text: exposeProblem(status.problem, ctx.view!.port, status.detail),
          }
        : null;
    },
  },
  sections: {
    easy: (ctx) => {
      const easy = ctx.view?.easy;
      const link =
        ctx.easyLink && ctx.easyLink.expires_ms > ctx.now ? ctx.easyLink : null;
      return {
        id: "easy",
        title: "Fast Connect",
        actions: easy?.enabled
          ? [
              {
                kind: "button",
                id: "new-link",
                label: link ? "새 QR" : "QR 만들기",
                disabled: !easy.site,
                run: ctx.newEasyLink,
              },
            ]
          : [],
        items: [
          {
            kind: "choice",
            id: "easy",
            label: "QR로 암호화 연결",
            hint: "연결을 맺은 기기는 공개 Nostr 중계 암호화를 거치고, WebRTC로 기기와 직접 연결돼요.",
            options: [
              { value: "off", label: "끔" },
              { value: "on", label: "켬" },
            ],
            value: easy?.enabled ? "on" : "off",
            pick: (value) => ctx.toggleEasy(value === "on"),
          },
          ...(easy?.enabled
            ? [
                {
                  kind: "text" as const,
                  id: "site",
                  label: "웹 앱 주소",
                  value: easy.custom_site ?? "",
                  placeholder: easy.site ?? "https://…",
                  save: ctx.saveSite,
                  hint: easy.custom_site
                    ? "직접 올린 DliteLoom 웹 앱 주소예요. 비우면 기본 주소로 돌아가요."
                    : easy.site
                      ? `QR이 여는 DliteLoom 웹 앱이에요. 직접 올렸다면 그 주소를 적으세요.`
                      : "이 빌드에는 기본 웹 앱 주소가 없어요. DliteLoom 웹 앱을 올린 https 주소를 적어 주세요.",
                },
                {
                  kind: "note" as const,
                  id: "relays",
                  tone: easy.relays ? ("muted" as const) : ("warn" as const),
                  text: easy.relays
                    ? `중계 ${easy.relays}곳에 연결됨`
                    : "중계에 연결하는 중이에요. 오래 걸리면 인터넷 연결을 확인해 주세요.",
                },
                ...(link
                  ? [
                      {
                        kind: "picture" as const,
                        id: "easy-qr",
                        src: `data:image/svg+xml;utf8,${encodeURIComponent(link.qr)}`,
                        alt: "Fast Connect QR",
                      },
                      {
                        kind: "note" as const,
                        id: "easy-expiry",
                        text: `${Math.max(1, Math.ceil((link.expires_ms - ctx.now) / 60000))}분 안에 휴대폰 카메라로 찍어 여세요. 등록 요청이 아래에 뜨면 승인하세요. 홈 화면에 추가하면 다음부터 바로 연결돼요.`,
                      },
                      {
                        kind: "button" as const,
                        id: "copy-easy",
                        label: "링크 복사",
                        run: () => ctx.copy(link.url),
                      },
                    ]
                  : []),
                {
                  kind: "note" as const,
                  id: "easy-fallback",
                  text: "회사·공용 네트워크처럼 직접 연결이 막힌 곳에서는 연결되지 않습니다. 아래 Private Connect(Tailscale)를 사용하세요.",
                },
              ]
            : []),
        ],
      };
    },
    access: (ctx) => ({
      id: "access",
      title: "Private Connect (Tailscale)",
      items: [
        {
          kind: "choice",
          id: "enabled",
          label: "휴대폰에서 접속 허용",
          hint: "Tailscale로 같은 tailnet의 기기에서만 열리며, 어떤 네트워크에서도 연결돼요.",
          options: [
            { value: "off", label: "끔" },
            { value: "on", label: "켬" },
          ],
          value: ctx.view?.status.enabled ? "on" : "off",
          pick: (value) => ctx.toggle(value === "on"),
        },
        ...(ctx.busy
          ? [
              {
                kind: "note" as const,
                id: "busy",
                text: "Tailscale을 설정하는 중… (최대 20초)",
              },
            ]
          : []),
      ],
    }),
    address: (ctx) =>
      ctx.view?.url
        ? {
            id: "address",
            title: "접속 주소",
            items: [
              {
                kind: "note",
                id: "url",
                label: "주소",
                text: ctx.view.url,
                hint: "휴대폰 카메라로 QR을 찍어 열고, 홈 화면에 추가하세요.",
              },
              ...(ctx.view.qr
                ? [
                    {
                      kind: "picture" as const,
                      id: "qr",
                      src: `data:image/svg+xml;utf8,${encodeURIComponent(ctx.view.qr)}`,
                      alt: `접속 주소 QR: ${ctx.view.url}`,
                    },
                  ]
                : []),
            ],
          }
        : null,
    code: (ctx) =>
      ctx.view?.status.enabled
        ? {
            id: "code",
            title: "기기 등록",
            actions: [
              {
                kind: "button",
                id: "new-code",
                label: ctx.code ? "새 코드" : "코드 받기",
                run: ctx.newCode,
              },
            ],
            items:
              ctx.code && ctx.code.expires_ms > ctx.now
                ? [
                    {
                      kind: "note",
                      id: "code",
                      label: ctx.code.code,
                      text: `${Math.max(1, Math.ceil((ctx.code.expires_ms - ctx.now) / 60000))}분 안에 입력`,
                      hint: "홈 화면 앱에서 이 코드를 입력하면 아래에 요청이 떠요. 한 번만 쓸 수 있어요.",
                    },
                  ]
                : [],
            empty: "코드를 받아 휴대폰의 홈 화면 앱에 입력하세요.",
          }
        : null,
    requests: (ctx) =>
      ctx.requests.map((r) => ({
        id: `request:${r.id}`,
        title: r.name || "이름 없는 기기",
        aside: `${ago(r.created_ms, ctx.now)} 요청`,
        actions: [
          {
            kind: "button",
            id: "deny",
            label: "거절",
            run: () => ctx.deny(r.id),
          },
          {
            kind: "button",
            id: "approve",
            label: "승인",
            primary: true,
            run: () => ctx.approve(r.id),
          },
        ],
        items: [
          {
            kind: "select",
            id: "scope",
            label: "권한",
            options: SCOPES,
            value: ctx.chosen[r.id] ?? "view",
            pick: (value) => ctx.choose(r.id, value as Scope),
          },
        ],
      })),
    devices: (ctx) =>
      ctx.view?.status.enabled || ctx.view?.easy.enabled || ctx.devices.length
        ? ctx.devices.length
          ? ctx.devices.map((d) => ({
              id: `device:${d.id}`,
              title: d.name || "이름 없는 기기",
              aside: scopeName(d.scope),
              actions: [
                {
                  kind: "button",
                  id: "revoke",
                  label: "등록 해제",
                  run: () => ctx.revoke(d.id),
                },
              ],
              items: [
                {
                  kind: "select",
                  id: "scope",
                  label: "권한",
                  options: SCOPES,
                  value: d.scope,
                  pick: (value) => ctx.setScope(d.id, value as Scope),
                },
                {
                  kind: "note",
                  id: "seen",
                  text: `마지막 접속 ${ago(d.last_seen_ms, ctx.now)} · 30일 동안 쓰지 않으면 해제돼요.`,
                },
              ],
            }))
          : {
              id: "devices",
              title: "등록된 기기",
              items: [],
              empty: "아직 등록된 기기가 없어요.",
            }
        : null,
  },
  status: (ctx) => ctx.failure || undefined,
};

// ── 앱 설치 안내 ─────────────────────────────────────────────────────────────

/** 브라우저 탭에서 연 등록 기기에 홈 화면 앱이 없을 때. prompt = 브라우저가 설치 창을 띄울 수 있음, steps = 직접 따라 할 순서(iOS). */
export interface InstallDialogContext {
  way: { kind: "prompt" } | { kind: "steps"; steps: readonly string[] };
  /** "나중에"를 누른 뒤: 설정에서 언제든 설치할 수 있다고 알리고 닫기만 남는다. */
  later: boolean;
  install: () => void;
  /** 나중에(그 뒤 안내를 보인다). */
  postpone: () => void;
  close: () => void;
}
const LATER_HINT = "설정 → 모바일에서 언제든지 앱으로 설치할 수 있어요.";
export type InstallDialogItemId = "close" | "later" | "install";
export type InstallDialogSectionId = "why";

export const INSTALL_DIALOG_SPECS: DialogSpecs<
  InstallDialogItemId,
  InstallDialogSectionId,
  InstallDialogContext
> = {
  items: {
    close: (ctx) => closeButton(ctx.close),
    later: (ctx) =>
      ctx.way.kind === "prompt" && !ctx.later
        ? { kind: "button", id: "later", label: "나중에", run: ctx.postpone }
        : null,
    install: (ctx) =>
      ctx.way.kind === "prompt" && !ctx.later
        ? {
            kind: "button",
            id: "install",
            label: "홈 화면에 추가",
            primary: true,
            run: ctx.install,
          }
        : {
            kind: "button",
            id: "install",
            label: "확인",
            primary: true,
            run: ctx.close,
          },
  },
  sections: {
    why: (ctx) =>
      ctx.later
        ? {
            id: "why",
            title: "나중에 설치할 수 있어요",
            items: [{ kind: "note", id: "later", text: LATER_HINT }],
          }
        : {
            id: "why",
            title: "이 기기에 앱이 설치돼 있지 않아요",
            items: [
              {
                kind: "note",
                id: "why",
                text: "홈 화면에 추가하면 앱처럼 바로 열고, 알림도 받을 수 있어요. 등록은 그대로 이어져요.",
              },
              ...(ctx.way.kind === "steps"
                ? [
                    ...ctx.way.steps.map(
                      (step, i): DialogItem => ({
                        kind: "note",
                        id: `step-${i}`,
                        text: `${i + 1}. ${step}`,
                      }),
                    ),
                    {
                      kind: "note",
                      id: "later",
                      tone: "muted",
                      text: LATER_HINT,
                    } as DialogItem,
                  ]
                : []),
            ],
          },
  },
};
