import type { DialogItem, LedState } from "../dialog";
import { closeButton, type DialogSpecs } from "./shared.ts";
import { UPDATE_FAILURES } from "./settings.ts";

// ── 기기 전환 ─────────────────────────────────────────────────────────────────

/** 데스크톱 한 줄: 상태, 이름, 버전, 동기화. */
export interface HostRow {
  id: string;
  name: string;
  /** 그 데스크톱이 마지막으로 말한 것. 아직 못 들었으면 null. */
  version: string | null;
  led: LedState;
  /** 상태의 이름. */
  state: string;
  /** 지금 화면의 데스크톱. */
  current: boolean;
  /** null: 이 화면으로는 열 수 없다(버전이 다름). */
  open: (() => void) | null;
  /** null: 뒤처지지 않았거나 연결돼 있지 않다. */
  sync: (() => void) | null;
  syncing: boolean;
}

export interface HostsDialogContext {
  hosts: readonly HostRow[];
  /** 동기화가 설치할 버전(`app.syncTo`): `latest` 최신 배포 버전, `highest` 설치된 최고 버전. */
  syncTo: string;
  chooseSyncTo: (value: string) => void;
  /** 방금 누른 것이 되지 않은 까닭. */
  failure: string | null;
  close: () => void;
}

export type HostsDialogItemId = "close" | "sync-to" | "failure";
export type HostsDialogSectionId = "hosts";

const FAILURES: Record<string, string> = {
  ...UPDATE_FAILURES,
  UNSAVED: "변경 사항을 저장하지 못해 전환을 중단했어요.",
  NONE: "그 버전으로 받을 공개 릴리스가 없어요.",
  VERSION: "설치할 버전을 알 수 없어요.",
  UNSUPPORTED: "이 앱은 스스로 업데이트할 수 없어요. 그 기기에서 직접 설치해 주세요.",
  DENIED: "이 기기에는 완전 권한이 없어 업데이트할 수 없어요.",
  OFFLINE: "연결이 끊겼어요. 다시 연결되면 시도해 주세요.",
};

const hostRow = (host: HostRow): DialogItem => ({
  kind: "row",
  id: host.id,
  led: host.led,
  state: host.state,
  label: host.name,
  text: host.version ?? "",
  current: host.current,
  run: host.open,
  action: {
    kind: "button",
    id: `sync:${host.id}`,
    label: host.syncing ? "동기화 중…" : "동기화",
    title: host.sync ? "설치하면 그 기기의 앱이 다시 시작하고, 작업 중인 에이전트와 터미널은 멈춰요." : undefined,
    disabled: !host.sync || host.syncing,
    run: () => host.sync?.(),
  },
});

export const HOSTS_DIALOG_SPECS: DialogSpecs<HostsDialogItemId, HostsDialogSectionId, HostsDialogContext> = {
  items: {
    close: (ctx) => closeButton(ctx.close),
    "sync-to": (ctx) => ({
      kind: "cycle",
      id: "sync-to",
      label: "동기화 버전",
      options: [
        { value: "latest", label: "최신 배포 버전", hint: "공개된 최신 릴리스로 맞춰요" },
        { value: "highest", label: "설치된 최고 버전", hint: "내 데스크톱 중 가장 높은 버전으로 맞춰요" },
      ],
      value: ctx.syncTo,
      pick: ctx.chooseSyncTo,
    }),
    failure: (ctx) => ctx.failure === null ? null : {
      kind: "note",
      id: "failure",
      tone: "danger",
      text: FAILURES[ctx.failure] ?? "동기화하지 못했어요. 잠시 뒤 다시 해 주세요.",
    },
  },
  sections: {
    hosts: (ctx) => ({ id: "hosts", title: "", items: ctx.hosts.map(hostRow) }),
  },
};
