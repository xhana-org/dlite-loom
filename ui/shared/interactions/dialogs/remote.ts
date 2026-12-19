import type { Scope } from "../../../services/host";
import type { EasyLink, KeyProtection, RemoteCode, RemoteDevice, RemoteRequest, RemoteView } from "../../../services/remote";
import { closeButton, type DialogSpecs } from "./shared.ts";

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
  | "devices"
  | "keys";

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

/** 서명 키(Easy Connect 키·VAPID 알림 키)가 있는 곳. 호스트가 키로 알려 준다. */
const KEY_PROTECTION: Record<KeyProtection, { text: string; tone?: "muted" | "warn" }> = {
  os: { text: "운영체제 키 저장소에 보관 중이에요(Windows 자격 증명 관리자·macOS 키체인·Linux Secret Service).", tone: "muted" },
  file: { text: "이 컴퓨터에 키 저장소가 없어 나만 읽을 수 있는 파일에 보관 중이에요. Linux라면 GNOME 키링이나 KWallet을 켜면 다음부터 키 저장소를 써요.", tone: "warn" },
};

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
    keys: (ctx) =>
      ctx.view?.keys
        ? {
            id: "keys",
            title: "서명 키 보관",
            items: [{ kind: "note", id: "keys", ...KEY_PROTECTION[ctx.view.keys] }],
          }
        : null,
  },
  status: (ctx) => ctx.failure || undefined,
};
