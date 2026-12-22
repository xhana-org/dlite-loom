import type { Scope } from "../../../services/host";
import type { EasyLink, KeyProtection, RemoteCode, RemoteDevice, RemoteView, RemoteWay } from "../../../services/remote";
import type { DialogIcon } from "../dialog";
import { closeButton, type DialogSpecs } from "./shared.ts";

// ── 원격 접근 ─────────────────────────────────────────────────────────────────

/** 원격 접근 창(타이틀바, 데스크톱에서만). 값은 모두 호스트(modules/remote_access) 것이다. */
export interface RemoteDialogContext {
  view: RemoteView | null;
  code: RemoteCode | null;
  devices: readonly RemoteDevice[];
  /** 켜고 끄는 중. */
  busy: boolean;
  /** Easy Connect의 일회용 QR 링크(받은 뒤). */
  easyLink: EasyLink | null;
  /** 링크 복사 직후 표시. */
  copied: boolean;
  toggleEasy: (on: boolean) => void;
  newEasyLink: () => void;
  openDeviceSettings: () => void;
  failure: string;
  now: number;
  toggle: (on: boolean) => void;
  /** Copies the page or pairing link to the clipboard. */
  copy: (text: string) => void;
  newCode: () => void;
  close: () => void;
}
export type RemoteDialogItemId = "close" | "problem" | "copy-link" | "keys";
export type RemoteDialogSectionId =
  | "easy"
  | "access"
  | "address"
  | "code"
  | "devices";

export const SCOPES: readonly { value: Scope; label: string; hint: string }[] =
  [
    { value: "view", label: "조회 전용", hint: "화면과 진행 상황을 조회만 할 수 있습니다." },
    {
      value: "manage",
      label: "완전 권한",
      hint: "터미널 입력, 저장 및 설정 변경을 허용합니다. 기기 관리는 PC에서만 가능합니다.",
    },
  ];

/** 기기가 마지막으로 들어온 길: 그림과 이름. 원격 접근 창의 두 길 이름 그대로. */
export const WAYS: Record<RemoteWay, { icon: DialogIcon; label: string }> = {
  private: { icon: "tailnet", label: "Private Connect (Tailscale)" },
  easy: { icon: "direct", label: "Fast Connect" },
};

/** 남은 시간을 mm:ss 형식으로. */
function countdown(expiresMs: number, now: number): string {
  const seconds = Math.max(0, Math.ceil((expiresMs - now) / 1000));
  const min = Math.floor(seconds / 60);
  const sec = seconds % 60;
  return `${String(min).padStart(2, "0")}:${String(sec).padStart(2, "0")} 남음`;
}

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
    case "GONE":
      return "Tailscale Serve가 더 이상 이 앱을 서빙하지 않아요(직접 끈 경우 등). 다시 쓰려면 끄고 다시 켜 주세요.";
    case "WITHDRAW":
      return `원격 접근은 껐지만 Tailscale Serve 설정을 거두지 못했어요${detail ? `(${detail})` : ""}. 남은 설정으로는 이 앱이 응답하지 않지만, 지우려면 직접 실행하세요: tailscale serve --https=443 off`;
    case "PUBLIC":
      return "443 포트가 Funnel(공개 인터넷)로 열려 있어 그대로 두었어요. 공개 노출은 지원하지 않아요. Funnel을 끈 뒤 다시 켜 주세요.";
    default:
      return `Tailscale 설정에 실패했어요${detail ? `(${detail})` : ""}. 직접 실행해 보세요: ${SERVE(port)}`;
  }
}

/** 서명 키(Easy Connect 키·VAPID 알림 키)가 있는 곳. 호스트가 키로 알려 준다. */
const KEY_PROTECTION: Record<KeyProtection, { text: string; tone?: "muted" | "warn" }> = {
  os: { text: "서명 키는 디바이스 운영체제 암호화를 거쳐 저장됩니다.", tone: "muted" },
  file: { text: "이 컴퓨터에 키 저장소가 없어 로컬 파일에 보관 중입니다.", tone: "warn" },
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
    keys: (ctx) =>
      ctx.view?.keys
        ? { kind: "note", id: "keys", ...KEY_PROTECTION[ctx.view.keys] }
        : null,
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
                label: "QR 재생성",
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
                ...(!easy.relays
                  ? [
                      {
                        kind: "note" as const,
                        id: "relays",
                        tone: "warn" as const,
                        text: "중계에 연결하는 중이에요. 오래 걸리면 인터넷 연결을 확인해 주세요.",
                      },
                    ]
                  : []),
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
                        text: countdown(link.expires_ms, ctx.now),
                        action: {
                          kind: "button" as const,
                          id: "copy-easy",
                          label: ctx.copied ? "복사됨" : "링크 복사",
                          run: () => ctx.copy(link.url),
                        },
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
                text: "Tailscale을 설정하는 중…",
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
                      text: countdown(ctx.code.expires_ms, ctx.now),
                      hint: "홈 화면 앱에서 이 코드를 입력하면 승인 창이 떠요. 한 번만 쓸 수 있어요.",
                    },
                  ]
                : [],
            empty: "코드를 받아 휴대폰의 홈 화면 앱에 입력하세요. 등록된 기기는 설정 → 연결된 기기에서 관리해요.",
          }
        : null,
    devices: (ctx) => ({
      id: "devices",
      title: `연결된 기기 ${ctx.devices.length}개`,
      icon: "mobile",
      actions: [
        {
          kind: "button",
          id: "device-settings",
          icon: "settings",
          label: "연결된 기기 설정",
          run: ctx.openDeviceSettings,
        },
      ],
      items: ctx.devices.map((device) => ({
        kind: "note",
        id: `device:${device.id}`,
        text: device.name || "이름 없는 기기",
        badge: device.way ? WAYS[device.way] : undefined,
      })),
      empty: "아직 등록된 기기가 없어요.",
    }),
  },
  status: (ctx) => ctx.failure || undefined,
};
