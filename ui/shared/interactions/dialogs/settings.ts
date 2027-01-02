import type { Scope } from "../../../services/host";
import type { RemoteWay } from "../../../services/remote";
import type { SettingRule } from "../../../services/settings";
import { GROUPS, SPECS, type GroupId, type SettingKey, type SettingValues, type Spec } from "../../settingsCatalog.ts";
import type { DialogButton, DialogGroup, DialogIcon, DialogItem, DialogSection, LedState } from "../dialog";
import { SCOPES, WAYS } from "./remote.ts";
import { accountKey, relayName } from "../../accounts.ts";
import { closeButton, type DialogSpecs } from "./shared.ts";
import { licenseGroups } from "./licenses.ts";

// ── 설정 ──────────────────────────────────────────────────────────────────────

/** 설정 창 문맥 — 값·한도는 백엔드(core/policy) 것이다. */
export interface SettingsDialogContext {
  values: SettingValues;
  /** 키별 종류·한도·기본값(백엔드 `KEYS`). 백엔드가 모르는 키의 칸은 서지 않는다. */
  rules: SettingRule[];
  problem: "FORMAT" | "READ" | null;
  acp?: {
    problem?: keyof typeof ACP_PROBLEMS | null;
    defaults: () => void;
    edit: () => void;
    reload: () => void;
    savingLaunchSwitch: boolean;
    setLaunchSwitch: (agent: string, name: string, enabled: boolean) => void;
  };
  /** 마지막 저장 실패 글(없으면 ""). */
  failure: string;
  /** 에이전트별 값은 바꾸는 에이전트만 담는다({ antigravity: "auto" }). */
  save: (key: SettingKey, value: number | boolean | string | Record<string, string>) => void;
  /** 기본 모드를 고를 에이전트들(쓰고 있고 설치된 것). */
  agents: AgentModes[];
  /** 그 에이전트의 세션이 열릴 모드를 정한다(""이면 에이전트가 스스로 여는 모드). */
  setMode: (agent: string, mode: string) => void;
  /** 에이전트 규칙 파일에 xhana 허용 규칙을 넣는다(허용 안 함이라고 답했어도). */
  allowXhana: (agent: string) => void;
  /** 계정을 여럿 둘 수 있는 에이전트들과 계정 동작. */
  accounts: AgentAccounts;
  relay: RelayContext;
  /** 모델 선택에 보일 프로바이더·모델과, 설치·추가·삭제 동작. */
  providers: ProviderModels;
  notify: NotifyContext;
  devices: DevicesContext;
  /** 이 데스크톱 앱의 웹 캐시(데스크톱 창이 아니면 null). */
  cache: WebCacheContext | null;
  /** 이 기기의 홈 화면 앱(데스크톱 창이면 null). */
  app: AppInstallContext | null;
  /** 버그·개선 제보 시트를 연다. */
  report: () => void;
  close: () => void;
}

export interface WebCacheContext {
  step: "idle" | "clearing" | "cleared" | "failed";
  clear: () => void;
}

function cacheItems(c: WebCacheContext): DialogItem[] {
  const clearing = c.step === "clearing";
  return [
    { kind: "note", id: "cache-about", text: "웹브라우징 임시 파일을 제거합니다. 대화, 설정, 로그인, 연결된 기기는 보존됩니다." },
    ...(c.step === "cleared" ? [{ kind: "note", id: "cache-state", text: "캐시를 지웠어요." } satisfies DialogItem] : []),
    ...(c.step === "failed" ? [{ kind: "note", id: "cache-state", tone: "danger", text: "캐시를 지우지 못했어요. 잠시 뒤 다시 해 주세요." } satisfies DialogItem] : []),
    { kind: "actions", id: "cache-actions", buttons: [{ kind: "button", id: "clear-cache", label: clearing ? "지우는 중…" : "캐시 삭제", disabled: clearing, run: c.clear }] },
  ];
}

export const UPDATE_FAILURES: Record<string, string> = {
  NETWORK: "새 버전을 확인하지 못했어요. 인터넷 연결을 확인하고 다시 해 주세요.",
  DOWNLOAD: "새 버전을 받지 못했어요. 잠시 뒤 다시 해 주세요.",
  INSTALL: "새 버전을 설치하지 못했어요. dliteloom.com에서 직접 받아 설치해 주세요.",
};

/** 기기 탭의 앱 설치 카드 문맥. installed = 홈 화면 앱으로 열림, prompt = 브라우저 설치 창, steps = 따라 할 순서. */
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
        label: "앱 상태",
        text: "앱으로 원격 연결됨",
      },
    ];
  if (app.way === "prompt")
    return [
      {
        kind: "actions",
        id: "app-actions",
        buttons: [
          {
            kind: "button",
            id: "app",
            label: "PWA 앱 설치",
            primary: true,
            run: app.install,
            title: "이 기기에 DliteLoom 앱을 설치해요. Progressive Web App(PWA) 기술이 적용된 앱입니다.",
          },
        ],
      },
    ];
  return [
    {
      kind: "note",
      id: "app",
      label: "PWA 모바일 설치 안내",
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
export type SettingsDialogSectionId = "general" | "chat" | "workspace" | "agents" | "accounts" | "notify" | "devices" | "feedback" | "licenses";

/** 연결된 기기 칸 문맥. 등록된 기기를 관리하는 곳은 여기 하나다: 데스크톱 창은 모두를 보고 권한을 바꾸며, 기기는 자기 자신만 본다. */
export interface DevicesContext {
  desktop: boolean;
  /** 데스크톱 현재 기기 정보(이름·별명). 있으면 기기 탭 맨 위에 카드로 선다. */
  current?: { name: string; alias: string; setAlias: (next: string) => void };
  /** 데스크톱: 등록된 기기들. 기기: 자기 하나(아직 모르면 빈 목록). */
  list: readonly { id: string; name: string; scope: Scope; created_ms: number; last_seen_ms: number; way: RemoteWay | null }[];
  /** 데스크톱이 그 기기의 권한을 바꾼다(연결돼 있으면 바로 다시 로그인). */
  setScope: (id: string, scope: Scope) => void;
  /** 데스크톱이 그 기기를, 기기가 자기를 해제한다. */
  release: (id: string) => void;
  /** 다른 데스크톱을 등록하는 페어링 화면을 연다. */
  connect: () => void;
}

function currentDeviceGroup(d: DevicesContext): DialogGroup | null {
  if (!d.current) return null;
  const { name, alias, setAlias } = d.current;
  return {
    id: "device-current",
    title: "현재 기기",
    hint: name,
    items: [
      {
        kind: "text",
        id: "device-current-alias",
        label: "별명",
        hint: "사이드바 표시 이름 (비우면 기기 이름 사용)",
        value: alias,
        placeholder: name,
        save: setAlias,
      },
    ],
  };
}

/** 이 컴퓨터 시계로 그날(YYYY-MM-DD). */
const day = (ms: number) => {
  const d = new Date(ms);
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
};

/** 기기마다 독립 카드: 데스크톱은 헤더에 경로·날짜·해제 아이콘 버튼을 두고 권한을 인라인 사이클로, 기기는 한 줄 상태+해제 버튼으로. */
function deviceGroups(d: DevicesContext): DialogGroup[] {
  return d.list.map((device): DialogGroup => {
    const name = device.name || "이름 없는 기기";
    if (!d.desktop) {
      return {
        id: `device:${device.id}`,
        title: name,
        items: [
          {
            kind: "note",
            id: `device:${device.id}`,
            text: "현재 연결된 기기",
            action: {
              kind: "button",
              id: `release:${device.id}`,
              label: "연결 해제",
              danger: true,
              run: () => d.release(device.id),
              title: "이 기기의 등록을 해제하고 등록 화면으로 돌아가요.",
            },
          },
        ],
      };
    }
    return {
      id: `device:${device.id}`,
      title: name,
      badge: device.way ? WAYS[device.way] : undefined,
      hint: `${day(device.created_ms)} ~ ${day(device.last_seen_ms)}`,
      actions: [
        {
          kind: "button",
          id: `release:${device.id}`,
          label: "연결 해제",
          icon: "unlink",
          danger: true,
          run: () => d.release(device.id),
          title: "연결 해제 (30일 미접속 시 자동 해제)",
        },
      ],
      items: [
        {
          kind: "cycle",
          id: `scope:${device.id}`,
          label: "권한",
          options: SCOPES,
          value: device.scope,
          pick: (value: string) => d.setScope(device.id, value as Scope),
        },
      ],
    };
  });
}

/** 한 에이전트와, 그 세션이 마지막으로 알려 준 `mode` 옵션의 선택지(아직 모르면 빈 목록). */
export interface AgentModes {
  key: string;
  name: string;
  /** 세션이 열리는 모드(""이면 에이전트가 스스로 여는 모드). */
  mode: string;
  launchSwitches?: Record<string, boolean>;
  modes: readonly { value: string; name: string; description?: string }[];
  /** 규칙 파일이 xhana를 아직 묻지 않고 실행하게 하지 않으면 true(앱이 넣을 수 없는 에이전트는 false). */
  xhanaMissing: boolean;
}

/** 세션을 열 때 적용할 모드. 에이전트가 알려 준 선택지를 그대로 표시한다. */
function agentModeItems(ctx: SettingsDialogContext): DialogItem[] {
  return ctx.agents.map((agent): DialogItem => {
    const value = agent.mode;
    const options = [
      { value: "", label: "Default", hint: "에이전트 기본 설정 값" },
      ...agent.modes.map((m) => ({ value: m.value, label: m.name, hint: m.description })),
    ];
    // 아직 세션을 연 적 없어 선택지를 모르는 값도 지금 값으로 보인다.
    if (!options.some((o) => o.value === value)) options.push({ value, label: value, hint: undefined });
    return {
      kind: "select",
      id: `mode.${agent.key}`,
      label: agent.name,
      hint: agent.modes.length ? "세션이 열릴 때 이 모드로 시작" : "세션을 한 번 열면 이 에이전트의 모드를 고를 수 있어요",
      options,
      value,
      pick: (next) => ctx.setMode(agent.key, next),
    };
  });
}

const LAUNCH_HINTS: Record<string, string> = {
  "--dangerously-skip-permissions": "파일 수정과 명령 실행을 포함한 모든 도구 요청 자동 승인",
  "--disable-telemetry": "Antigravity의 사용 통계 전송을 끕니다.",
};

function launchGroups(ctx: SettingsDialogContext): DialogGroup[] {
  const acp = ctx.acp;
  if (!acp) return [];
  return ctx.agents.flatMap((agent) => {
    const items = Object.entries(agent.launchSwitches ?? {}).filter(([name]) => Object.hasOwn(LAUNCH_HINTS, name)).map(([name, checked]): DialogItem => ({
      kind: "switch",
      id: `launch:${agent.key}:${name}`,
      label: name,
      hint: `${LAUNCH_HINTS[name]} 다음 연결부터 적용돼요.`,
      checked,
      disabled: acp.savingLaunchSwitch || !!acp.problem,
      toggle: (enabled) => acp.setLaunchSwitch(agent.key, name, enabled),
    }));
    return items.length ? [{ id: `launch:${agent.key}`, title: `${agent.name} 실행 설정`, items }] : [];
  });
}

function xhanaItems(ctx: SettingsDialogContext): DialogItem[] {
  return ctx.agents.filter((agent) => agent.xhanaMissing).map((agent): DialogItem => {
    return {
      kind: "actions",
      id: `xhana-actions:${agent.key}`,
      buttons: [
        {
          kind: "button",
          id: `xhana:${agent.key}`,
          label: `${agent.name}에서 xhana 실행 허용`,
          run: () => ctx.allowXhana(agent.key),
          title: "에이전트 설정 파일에 규칙을 넣어, xhana 명령 하나짜리 줄은 묻지 않고 실행해요.",
        },
      ],
    };
  });
}

/** 먼저 깔아야 하는 프로그램: 까는 명령(이 컴퓨터에서 칠 것이 없으면 null)과 만든 곳의 안내 페이지. */
export interface ProviderNeed {
  name: string;
  line: string | null;
  page: string;
}

/** 프로바이더 한 줄에 필요한 것. 쓰는 것과 쓰지 않는 것이 한 목록에 선다. */
export interface ProviderEntry {
  key: string;
  name: string;
  /** 쓰는 프로바이더(acp.json에 있고 끄지 않은 것). 아니면 연결해야 한다. */
  connected: boolean;
  installed: boolean;
  /** 쓰지 않지만 이 컴퓨터에 이미 깔려 있다. */
  here: boolean;
  /** 앱이 받아 오지 못하는 것을 받는 공식 페이지. */
  page: string | null;
  need: ProviderNeed | null;
  /** 설치돼 있지만 그대로는 쓸 수 없는 까닭. */
  trouble: "signed_out" | "failed" | null;
  /** 에이전트가 내놓은 로그인 방법들. 둘 이상이면 자세히 보기에서 고른다(앱이 로그인 명령을 아는 것은 비어 있다). */
  signIns: readonly { id: string; name: string; description: string | null }[];
  /** 지금 사용자가 시킨 일. */
  busy: "connect" | "sign_in" | null;
  /** 설치(설치된 것은 업데이트) 명령. 없으면 앱이 설치하지 못한다. */
  install: string | null;
  /** 설치된 것을 같은 명령으로 업데이트할 수 있으면 true. */
  updates: boolean;
  /** 앱이 마지막으로 설치·업데이트한 때를 읽는 말("3일 전"). */
  updated: string | null;
  /** 설치 명령이 터미널 탭에서 돌고 있으면 true. */
  installing: boolean;
  /** 사용자가 더한 프로바이더(꺼도 자세히 보고 지울 수 있다). 나머지는 앱이 기본 지원하는 것이다. */
  custom: boolean;
  models: readonly { value: string; name: string; description?: string; custom: boolean }[];
}

/** 에이전트 탭의 프로바이더·모델 관리: 목록에서 하나를 누르면 그 자리에서 자세히 본다. */
export interface ProviderModels {
  list: readonly ProviderEntry[];
  /** 찾는 글. 있으면 목록은 그 이름들만이다. */
  query: string;
  find: (text: string) => void;
  /** 바로 쓸 수 없는 나머지도 펼쳐 보이는지. */
  more: boolean;
  setMore: (open: boolean) => void;
  /** ACP 레지스트리를 다시 받는 중인지. */
  reloading: boolean;
  /** ACP 레지스트리를 다시 받는다: 연결할 수 있는 것, 아이콘, 연결한 것의 버전. */
  reload: () => void;
  /** 자세히 보는 프로바이더(목록이면 null). */
  open: string | null;
  /** 모델 목록을 다시 묻는 중인 프로바이더. */
  refreshing: string | null;
  /** 에이전트에게 묻고 있는 모델 ID. */
  asking: string | null;
  select: (agent: string | null) => void;
  refresh: (agent: string) => void;
  /** 설치·업데이트 명령을 돌린다. 도는 중이면 그 터미널 탭을 보인다. */
  install: (agent: string) => void;
  /** 먼저 깔아야 하는 프로그램을 깐다(칠 명령이 없으면 그 안내 페이지를 연다). */
  installNeed: (agent: string) => void;
  /** 쓰기 시작하고 모델을 묻는다. 이미 쓰는 것은 다시 묻는다. */
  connect: (agent: string) => void;
  /** 쓰지 않는다. 고쳐 둔 실행 설정은 남는다. */
  disconnect: (agent: string) => void;
  /** 목록에 없는 프로바이더를 실행 명령으로 연결한다. */
  connectLine: (line: string) => void;
  /** `way`: 로그인 방법의 id. 없으면 앱이 아는 명령이나 하나뿐인 방법으로. */
  signIn: (agent: string, way?: string) => void;
  openPage: (agent: string) => void;
  /** 사용자가 더한 프로바이더를 지운다. */
  remove: (agent: string) => void;
  /** 에이전트에게 이 ID의 모델을 묻고, 받아 주면 목록에 넣는다. */
  addModel: (agent: string, id: string) => void;
  /** 사용자가 넣은 모델을 목록에서 뺀다. */
  forget: (agent: string, model: string) => void;
}

const MODEL_COUNT = (p: ProviderEntry) => `모델 ${p.models.length}개`;

/** 지금 상태를 읽는 말과, 쓸 수 있게 하려면 할 일 하나(없으면 바로 쓸 수 있다). */
function providerState(p: ProviderEntry, c: ProviderModels): { led: LedState; text: string; action?: DialogButton } {
  const button = (id: string, label: string, run: (agent: string) => void, title?: string): DialogButton =>
    ({ kind: "button", id: `provider-${id}:${p.key}`, label, title, disabled: !!p.busy, run: () => run(p.key) });
  if (p.installing) return { led: "wait", text: p.installed ? "업데이트 중" : "설치 중", action: button("install", "터미널 보기", c.install) };
  if (p.busy) return { led: "wait", text: p.busy === "connect" ? "연결 중…" : "로그인 기다리는 중…" };
  if (p.connected && p.installed) {
    if (p.trouble === "signed_out") return { led: "off", text: "로그인 필요", action: button("sign-in", "로그인", p.signIns.length > 1 ? c.select : (agent) => c.signIn(agent, p.signIns[0]?.id)) };
    if (p.trouble === "failed") return { led: "off", text: "연결 안 됨", action: button("connect", "다시 연결", c.connect) };
    return { led: "on", text: MODEL_COUNT(p), action: p.updates ? button("install", "업데이트", c.install, p.install ?? undefined) : undefined };
  }
  if (p.need) return { led: "none", text: `${p.need.name} 필요`, action: button("need", `${p.need.name} 설치`, c.installNeed, p.need.line ?? p.need.page) };
  if (!p.installed && p.install) return { led: "none", text: "설치 필요", action: button("install", "설치", c.install, p.install) };
  if (p.connected) return { led: "none", text: "실행 파일 없음", action: button("connect", "다시 연결", c.connect) };
  if (p.here) return { led: "none", text: "이 컴퓨터에 있음", action: button("connect", "연결", c.connect) };
  if (p.page) return { led: "none", text: "", action: button("page", "공식 페이지", c.openPage, p.page) };
  return { led: "none", text: "", action: button("connect", "연결", c.connect) };
}

/** 위에서부터: 바로 쓸 수 있는 것, 손볼 것, 이 컴퓨터에 있는 것. 나머지는 3. 사용자가 더한 것이 먼저다. */
const providerRank = (p: ProviderEntry) => (near(p) ? (p.here ? 2 : p.trouble ? 1 : 0) : 3) - (p.custom ? 0.5 : 0);
/** 접지 않고 보이는 것: 이 컴퓨터에서 이미 도는 것과 깔려 있는 것. 사용자가 더한 것은 막혀 있어도 보인다. */
const near = (p: ProviderEntry) => (p.connected && p.installed) || p.here || p.custom;

/** 목록: 찾는 칸, 쓸 수 있는 것, 접어 둔 나머지. 찾는 동안은 맞는 것이 모두 서고, 없으면 친 글을 명령으로 연결할 수 있다. */
function providerListGroups(c: ProviderModels): DialogGroup[] {
  const row = (p: ProviderEntry): DialogItem => {
    const { led, text, action } = providerState(p, c);
    return {
      kind: "row",
      id: `provider:${p.key}`,
      led,
      state: text || "연결 전",
      provider: p.key,
      label: p.name,
      sub: text,
      text: p.installed && p.updated ? `${p.updated} 업데이트` : "",
      current: false,
      run: p.connected || p.custom ? () => c.select(p.key) : action && !action.disabled ? action.run : null,
      action,
    };
  };
  const sorted = [...c.list].sort((a, b) => providerRank(a) - providerRank(b));
  const query = c.query.trim();
  const asked = query.toLowerCase();
  const found = query ? sorted.filter((p) => p.name.toLowerCase().includes(asked) || p.key.includes(asked)) : sorted.filter(near);
  const rest = query ? [] : sorted.filter((p) => !found.includes(p));
  const groups: DialogGroup[] = [
    {
      id: "provider-find",
      items: [{ kind: "text", id: "provider-find", label: "프로바이더 찾기", placeholder: "프로바이더 이름", value: c.query, save() {}, find: c.find }],
    },
    {
      id: "providers",
      title: "프로바이더·모델",
      actions: [{
        kind: "button",
        id: "providers-reload",
        label: c.reloading ? "프로바이더 목록 받는 중…" : "프로바이더 목록 새로고침",
        icon: "refresh",
        spinning: c.reloading,
        disabled: c.reloading,
        run: c.reload,
      }],
      items: query && !found.length
        ? [{
            kind: "row", id: "provider-line", led: "none", state: "목록에 없음", label: query, sub: "목록에 없음", text: "", current: false,
            run: () => c.connectLine(query),
            action: { kind: "button", id: "provider-line-connect", label: "이 명령으로 연결", title: "ACP를 지원하는 에이전트의 실행 명령이면 연결할 수 있어요. 예: omp acp", run: () => c.connectLine(query) },
          }]
        : found.map(row),
    },
  ];
  if (rest.length)
    groups.push({
      id: "providers-more",
      title: "더 보기",
      hint: `${rest.length}개`,
      actions: [{ kind: "button", id: "providers-more", label: c.more ? "접기" : "펼치기", run: () => c.setMore(!c.more) }],
      items: c.more ? rest.map(row) : [],
    });
  return groups;
}

/** 자세히: 켬과 상태 카드, 모델 카드. 끈 것은 켬만 선다. 모델은 ID로 이 프로바이더에 물어 더하고, 더한 것은 지운다. */
function providerDetailGroups(p: ProviderEntry, c: ProviderModels): DialogGroup[] {
  const refreshing = c.refreshing === p.key;
  const state = providerState(p, c);
  const ready = state.led === "on";
  const ways = p.trouble === "signed_out" && !p.busy && p.signIns.length > 1 ? p.signIns : [];
  const head: DialogItem[] = [{
    kind: "switch",
    id: `provider-on:${p.key}`,
    label: "사용",
    hint: "끄면 모델 선택창과 사용량에서 빠져요. 고쳐 둔 실행 설정은 남아요.",
    checked: p.connected,
    disabled: !!p.busy,
    toggle: (on) => (on ? c.connect : c.disconnect)(p.key),
  }];
  if (p.connected && (!ready || state.action))
    head.push({
      kind: "note",
      id: `provider-state:${p.key}`,
      label: ready ? "업데이트" : "상태",
      hint: state.action?.title,
      text: ready ? (p.updated ? `${p.updated} 업데이트` : "설치됨") : state.text,
      tone: ready || state.led === "wait" ? "muted" : "warn",
      action: ways.length ? undefined : state.action,
    });
  for (const way of ways)
    head.push({
      kind: "note",
      id: `provider-sign-in:${p.key}/${way.id}`,
      label: way.name,
      hint: way.description ?? undefined,
      text: "",
      action: { kind: "button", id: `provider-sign-in:${p.key}/${way.id}`, label: "로그인", run: () => c.signIn(p.key, way.id) },
    });
  const actions: DialogButton[] = [];
  if (p.connected && p.installed)
    actions.push({
      kind: "button",
      id: `provider-refresh:${p.key}`,
      label: refreshing ? "모델 목록 묻는 중…" : "모델 목록 새로고침",
      icon: "refresh",
      spinning: refreshing,
      disabled: refreshing,
      run: () => c.refresh(p.key),
    });
  if (p.custom)
    actions.push({
      kind: "button",
      id: `provider-remove:${p.key}`,
      label: `${p.name} 삭제`,
      icon: "trash",
      danger: true,
      run: () => c.remove(p.key),
    });
  const groups: DialogGroup[] = [{ id: `provider:${p.key}`, title: p.name, provider: p.key, back: () => c.select(null), actions, items: head }];
  if (!p.connected || !p.installed) return groups;
  const models: DialogItem[] = p.models.map((m) => ({
    kind: "note",
    id: `model:${p.key}/${m.value}`,
    label: m.name,
    hint: m.description ?? (m.name !== m.value ? m.value : undefined),
    text: "",
    action: m.custom ? { kind: "button", id: `model-forget:${p.key}/${m.value}`, label: `${m.name} 삭제`, icon: "trash", danger: true, run: () => c.forget(p.key, m.value) } : undefined,
  }));
  if (!models.length) models.push({ kind: "note", id: `models-empty:${p.key}`, text: "아직 알려 준 모델이 없어요. 새로고침하거나 세션을 한 번 열어 주세요." });
  models.push({
    kind: "text",
    id: `model-add:${p.key}`,
    label: "모델 추가",
    placeholder: "모델 ID로 추가 (예: claude-opus-5-5)",
    value: "",
    submit: c.asking ? "확인 중…" : "추가",
    disabled: !!c.asking,
    save: (id) => c.addModel(p.key, id),
  });
  groups.push({ id: `models:${p.key}`, title: "모델", hint: MODEL_COUNT(p), items: models });
  return groups;
}

/** 계정을 여럿 둘 수 있는 에이전트마다 그 계정 번호들(자기 계정 0이 맨 앞). 동작은 계정 키로. */
export interface AgentAccounts {
  agents: readonly { key: string; name: string; accounts: readonly number[] }[];
  /** 계정 키를 보이는 이름으로. */
  label: (account: string) => string;
  /** 그 에이전트의 계정을 하나 더 만들고 새 터미널에서 로그인한다. */
  add: (agent: string) => void;
  /** 그 계정(에이전트 자기 계정도)으로 새 터미널에서 다시 로그인한다. */
  login: (account: string) => void;
  /** 지우기를 한 번 더 확인받는 계정(없으면 null). 첫 누름은 확인을 띄울 뿐이다. */
  arming: string | null;
  arm: (account: string | null) => void;
  /** 계정과 거기 둔 로그인·대화 기록을 지운다. */
  remove: (account: string) => void;
}

const ACCOUNT = "agents.account" satisfies SettingKey;

/** 에이전트마다 독립 계정 카드: 기본 계정 선택, 로그인·추가·삭제 동작을 한 카드에 묶는다. */
function accountGroups(ctx: SettingsDialogContext): DialogGroup[] {
  if (!ctx.rules.some((r) => r.key === ACCOUNT)) return [];
  const picked = ctx.values[ACCOUNT] ?? {};
  return ctx.accounts.agents.map((agent): DialogGroup => {
    const name = (n: number) => ctx.accounts.label(accountKey(agent.key, n));
    const value = picked[agent.key] || "0";
    const options = agent.accounts.map((n) => ({ value: String(n), label: name(n), hint: n ? undefined : "에이전트가 원래 로그인한 계정" }));
    // 지금 값이 목록에 없으면(지워진 계정) 그대로 보인다.
    if (!options.some((o) => o.value === value)) options.push({ value, label: name(Number(value)), hint: undefined });
    const items: DialogItem[] = [
      {
        kind: "select",
        id: `${ACCOUNT}.${agent.key}`,
        label: "기본 계정",
        hint: "새 세션이 이 계정으로 로그인해요. 열린 세션은 채팅의 계정 칸에서 바꿔요.",
        options,
        value,
        pick: (next) => ctx.save(ACCOUNT, { [agent.key]: next === "0" ? "" : next }),
      },
    ];
    const loginBtn = (key: string): DialogButton => ({
      kind: "button",
      id: `account-login:${key}`,
      label: `${ctx.accounts.label(key)} 로그인`,
      run: () => ctx.accounts.login(key),
      title: "새 터미널에서 이 계정으로 다시 로그인해요.",
    });
    const addBtn: DialogButton = {
      kind: "button",
      id: `account-add:${agent.key}`,
      label: "계정 추가",
      run: () => ctx.accounts.add(agent.key),
      title: "계정을 하나 더 만들고, 새 터미널에서 그 계정으로 로그인해요.",
    };
    const buttons: DialogButton[] = [loginBtn(agent.key)];
    const warnings: DialogItem[] = [];
    for (const n of agent.accounts.filter(Boolean)) {
      const key = accountKey(agent.key, n);
      buttons.push(loginBtn(key));
      if (ctx.accounts.arming === key) {
        warnings.push(
          {
            kind: "note",
            id: `account-warn:${key}`,
            tone: "danger",
            text: `${ctx.accounts.label(key)}의 로그인과, 이 계정으로 ${agent.name}가 남긴 대화 기록이 지워져요. 되돌릴 수 없어요.`,
          },
          {
            kind: "actions",
            id: `account-confirm:${key}`,
            buttons: [
              { kind: "button", id: `account-remove:${key}`, label: `${ctx.accounts.label(key)} 삭제 확정`, danger: true, run: () => ctx.accounts.remove(key) },
              { kind: "button", id: `account-keep:${key}`, label: "취소", run: () => ctx.accounts.arm(null) },
            ],
          },
        );
      } else {
        buttons.push({
          kind: "button",
          id: `account-arm:${key}`,
          label: `${ctx.accounts.label(key)} 삭제`,
          danger: true,
          run: () => ctx.accounts.arm(key),
          title: "이 계정과 거기 둔 로그인·대화 기록을 지워요. 이 계정을 쓰는 세션이 있거나 새 세션의 계정이면 지울 수 없어요.",
        });
      }
    }
    buttons.push(addBtn);
    items.push({ kind: "actions", id: `account-actions:${agent.key}`, buttons }, ...warnings);
    return { id: `account:${agent.key}`, title: `${agent.name} 계정`, items };
  });
}

/** 릴레이 대상을 고르는 데 쓰는 것. 계정은 읽기만 한다. */
export interface RelayContext {
  /** 쓰는 에이전트: 각자의 새 세션이 한도에서 넘어갈 곳을 고른다. */
  agents: readonly { key: string; name: string }[];
  /** 넘어갈 수 있는 계정의 수: 쓰는 에이전트 모두의 것, 계정이 하나뿐인 에이전트도. */
  targets: number;
  /** 계정 키를 보이는 이름으로. */
  label: (account: string) => string;
  /** 모델 선택창(아래 칸에 계정)으로 고른다. */
  pick: (agent: string) => void;
}

const RELAY = "agents.relay" satisfies SettingKey;
const RELAY_TARGET = "agents.relayTarget" satisfies SettingKey;

/** 릴레이 카드: 켬·끔, 이어 가는 곳, 켜져 있으면 에이전트마다 넘어갈 곳(빈 값은 끔). */
function relayGroup(ctx: SettingsDialogContext): DialogGroup | null {
  const group = groupCard("relay", ctx);
  if (!group || !ctx.values[RELAY]) return group;
  const to = ctx.values[RELAY_TARGET] ?? {};
  const rows = ctx.relay.agents.map((agent): DialogItem => ({
    kind: "note",
    id: `${RELAY_TARGET}-row.${agent.key}`,
    label: `${agent.name} 한도에서`,
    text: relayName(to[agent.key] ?? "", ctx.relay.label) ?? "멈춤",
    action: {
      kind: "button",
      id: `${RELAY_TARGET}.${agent.key}`,
      label: "변경",
      title: "새 세션의 계정이 사용량 한도에 걸리면 고른 계정의 새 세션으로 넘어가 마지막 대화를 받아 이어 가요. 다른 프로바이더면 고른 모델, 안 골랐으면 역할 모델 노드의 그 프로바이더 첫 모델로.",
      run: () => ctx.relay.pick(agent.key),
    },
  }));
  const alone: DialogItem = { kind: "note", id: "relay-alone", tone: "muted", text: "넘어갈 다른 계정이 없어요. 프로바이더를 하나 더 연결하거나 계정을 추가해 주세요." };
  return { ...group, items: [...group.items, ...(ctx.relay.targets > 1 ? rows : [alone])] };
}

/** 대화 인계 카드: 계정을 바꾸거나 릴레이로 넘어갈 수 있을 때만. */
function handoffGroup(ctx: SettingsDialogContext): DialogGroup | null {
  return ctx.values[RELAY] || ctx.accounts.agents.some((a) => a.accounts.length > 1) ? groupCard("handoff", ctx) : null;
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
  /** 사용자나 에이전트가 걸어 둔, 시간을 기다리는 알림 수. */
  waiting: number;
  toggle: (on: boolean) => void;
  test: () => void;
}

function notifyItems(n: NotifyContext): DialogItem[] {
  const items: DialogItem[] = [];
  if (n.support === "ok")
    items.push({
      kind: "switch",
      id: "notify-here",
      label: "현재 기기에서 알림 활성화",
      hint: "활성화할 디바이스에서 알림을 허용해주세요",
      checked: Boolean(n.subscribed),
      toggle: (on) => n.toggle(on),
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
    kind: "actions",
    id: "notify-actions",
    buttons: [
      {
        kind: "button",
        id: "notify-test",
        label: n.busy ? "보내는 중…" : "테스트 알림 전송",
        disabled: n.busy,
        run: n.test,
        title: n.desktop
          ? "알림을 켠 모든 기기로 시험 알림을 보내요."
          : "이 기기로 시험 알림을 보내요.",
      },
    ],
  });
  if (n.result)
    items.push({ kind: "note", id: "notify-result", text: n.result });
  if (n.waiting)
    items.push({ kind: "note", id: "notify-waiting", tone: "muted", text: `예약된 알림이 ${n.waiting}개 있습니다.` });
  return items;
}

const ACP_PROBLEMS = {
  FORMAT: 'acp.json의 형식을 확인해 주세요. 실행 파일과 인자는 "command": "agy", "args": ["acp"]처럼 나눠 적어주세요',
  READ: "acp.json을 읽을 수 없어요.",
  VALUE: "에이전트 키, 이름, 실행 파일과 인자를 확인해 주세요.",
  ENV: "환경변수 이름을 확인하고 앱이 관리하는 경로와 세션 변수를 제외해 주세요.",
};

function acpItems(acp: NonNullable<SettingsDialogContext["acp"]>): DialogItem[] {
  const items: DialogItem[] = [
    { kind: "note", id: "acp-help", text: "acp.json에 적힌 에이전트만 사용하고, 적지 않은 값은 앱 기본값을 따릅니다. enabled: false면 나머지 설정을 둔 채 끕니다. command: 실행 파일 명령(앱이 모르는 에이전트는 필수), args: 하위 명령을 포함한 모든 인자를 순서대로, mode: 세션이 열릴 모드. 저장한 뒤 다시 읽으면 다음 연결부터 적용됩니다." },
    { kind: "actions", id: "acp-actions", buttons: [
      { kind: "button", id: "acp-defaults", label: "기본 설정 보기", title: "참고용 파일입니다. acp.default.json을 편집해도 설정에 반영되지 않습니다.", run: acp.defaults },
      { kind: "button", id: "acp-edit", label: "acp.json 열기", run: acp.edit },
      { kind: "button", id: "acp-reload", label: "다시 읽기", run: acp.reload },
    ] },
  ];
  if (acp.problem) items.push({ kind: "note", tone: "danger", id: "acp-error", text: ACP_PROBLEMS[acp.problem] });
  return items;
}

const PROBLEMS = {
  FORMAT:
    "settings.json 형식이 깨진 것 같습니다. 기본값을 출력합니다. 변경시 새로 저장됩니다.",
  READ: "settings.json을 읽지 못해 기본값을 출력합니다. 변경시 새로 저장됩니다.",
} as const;

/** 키 하나의 칸: SPECS의 화면 말과 백엔드 규칙으로. 규칙이 없거나 `when` 토글이 꺼져 있으면 null. */
function settingItem(key: SettingKey, ctx: SettingsDialogContext): DialogItem | null {
  const spec: Spec = SPECS[key];
  const rule = ctx.rules.find((r) => r.key === key);
  if (!rule || (spec.when && !ctx.values[spec.when as SettingKey])) return null;
  const head = { id: key, label: spec.label, hint: spec.hint };
  const value = ctx.values[key];
  if (rule.kind === "count" && spec.kind === "count") {
    if (spec.steps)
      return {
        ...head, kind: spec.cycle ? "cycle" : "choice",
        options: spec.steps.map((label, i) => ({ value: String(rule.min + i), label })),
        value: String(value),
        pick: (next) => ctx.save(key, Number(next)),
      };
    if (spec.time)
      return { ...head, kind: "time", fallback: rule.default, value: value as number, save: (next) => ctx.save(key, next) };
    return {
      ...head, kind: "count", unit: spec.unit, min: rule.min, max: rule.max, fallback: rule.default,
      value: value as number, save: (next) => ctx.save(key, next),
    };
  }
  if (rule.kind === "choice" && spec.kind === "choice") {
    if (spec.switch) {
      const [off = "", on = ""] = rule.choices;
      const [offLabel, onLabel] = spec.choices;
      return {
        ...head, kind: "switch",
        checked: String(value) === on,
        offLabel, onLabel,
        toggle: (next) => ctx.save(key, next ? on : off),
      };
    }
    return {
      ...head, kind: spec.cycle ? "cycle" : spec.dropdown ? "select" : "choice",
      options: rule.choices.map((choice, i) => ({ value: choice, label: spec.choices[i] ?? choice })),
      value: String(value),
      pick: (next) => ctx.save(key, next),
    };
  }
  if (rule.kind === "text" && spec.kind === "text")
    return { ...head, kind: "text", placeholder: spec.placeholder, value: String(value), save: (next) => ctx.save(key, next) };
  if (rule.kind === "toggle" && spec.kind === "toggle") {
    const [off, on] = spec.choices ?? ["끔", "켬"];
    if (!spec.cycle && off === "끔" && on === "켬") {
      return {
        ...head, kind: "switch",
        checked: Boolean(value),
        toggle: (next) => ctx.save(key, next),
      };
    }
    return {
      ...head, kind: spec.cycle ? "cycle" : "choice",
      options: [{ value: "off", label: off }, { value: "on", label: on }],
      value: value ? "on" : "off",
      pick: (next) => ctx.save(key, next === "on"),
    };
  }
  return null;
}

/** 분류 하나의 하위 카드: 비어 있으면 null. */
function groupCard(id: GroupId, ctx: SettingsDialogContext): DialogGroup | null {
  const group = GROUPS[id];
  const items = group.keys.map((key) => settingItem(key, ctx)).filter((item): item is DialogItem => item !== null);
  return items.length ? { id, title: group.title, items } : null;
}

function card(id: string, title: string, items: DialogItem[]): DialogGroup | null {
  return items.length ? { id, title, items } : null;
}

function tabSection(id: SettingsDialogSectionId, title: string, icon: DialogIcon, groups: (DialogGroup | null)[], empty?: string): DialogSection {
  return { id, title, icon, items: [], groups: groups.filter((g): g is DialogGroup => g !== null), empty };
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
    general: (ctx) => tabSection("general", "일반", "settings", [
      groupCard("appearance", ctx),
      groupCard("app", ctx),
      ctx.cache ? card("cache", "저장 공간", cacheItems(ctx.cache)) : null,
    ]),
    chat: (ctx) => tabSection("chat", "채팅", "chat", [
      groupCard("chatHistory", ctx),
      groupCard("chatMeta", ctx),
      groupCard("chatFold", ctx),
      groupCard("chatSession", ctx),
    ]),
    workspace: (ctx) => tabSection("workspace", "작업 환경", "terminal", [
      groupCard("terminal", ctx),
      groupCard("git", ctx),
    ]),
    // 프로바이더 하나를 자세히 보는 동안은 그것만 선다.
    // 목록을 아직 읽지 못했으면 프로바이더 카드는 서지 않는다.
    agents: (ctx) => {
      const c = ctx.providers;
      const open = c.list.find((p) => p.key === c.open);
      if (open)
        return { ...tabSection("agents", "에이전트", "agent", providerDetailGroups(open, c)),
          page: { id: `provider:${open.key}`, depth: 1, back: () => c.select(null) } };
      return { ...tabSection("agents", "에이전트", "agent", [
        ...(c.list.length ? providerListGroups(c) : []),
        card("modes", "기본 모드", agentModeItems(ctx)),
        ...launchGroups(ctx),
        card("xhana", "xhana 실행 규칙", xhanaItems(ctx)),
        ctx.acp ? card("acp", "ACP 고급 설정", acpItems(ctx.acp)) : null,
        relayGroup(ctx),
        handoffGroup(ctx),
      ]), page: { id: "list", depth: 0 } };
    },
    accounts: (ctx) => tabSection("accounts", "계정 및 사용량", "usage", [
      ...accountGroups(ctx),
      groupCard("usage", ctx),
    ]),
    notify: (ctx) => tabSection("notify", "알림", "notify", [
      card("notify-device", "이 기기", notifyItems(ctx.notify)),
      groupCard("notifyKinds", ctx),
      groupCard("notifyQuiet", ctx),
    ]),
    devices: (ctx) => ({ ...tabSection(
      "devices",
      "기기",
      "mobile",
      [
        currentDeviceGroup(ctx.devices),
        ctx.app ? card("app", "홈 화면 앱", appItems(ctx.app)) : null,
        ...deviceGroups(ctx.devices),
      ],
      ctx.devices.desktop ? "아직 등록된 기기가 없어요." : undefined,
    ), actions: [{ kind: "button", id: "connect", label: "다른 데스크톱 연결", run: ctx.devices.connect }] }),
    feedback: (ctx) => ({ ...tabSection("feedback", "버그·개선 제보", "bug", []), bottom: true, run: () => ctx.report() }),
    licenses: () => ({
      ...tabSection("licenses", "오픈소스 라이선스", "license", licenseGroups()),
      bottom: true,
    }),
  },
  status: (ctx) => ctx.failure || undefined,
};
