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
  /** null: 최신이거나, 지금 업데이트를 받을 수 없는 상태다. */
  sync: (() => void) | null;
  syncing: boolean;
}

export interface HostsDialogContext {
  hosts: readonly HostRow[];
  /** 동기화하지 못한 데스크톱의 이름과 까닭. */
  failure: { name: string; code: string } | null;
  /** 열린 것을 저장하지 못해 전환을 멈췄다. */
  stuck: boolean;
  close: () => void;
}

export type HostsDialogItemId = "close" | "failure" | "stuck";
export type HostsDialogSectionId = "hosts";

const FAILURES: Record<string, string> = {
  ...UPDATE_FAILURES,
  NONE: "아직 공개된 새 버전이 없어요.",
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
    stuck: (ctx) => !ctx.stuck ? null : {
      kind: "note",
      id: "stuck",
      tone: "danger",
      text: "변경 사항을 저장하지 못해 전환을 중단했어요.",
    },
    failure: (ctx) => ctx.failure && {
      kind: "note",
      id: "failure",
      tone: "danger",
      text: `${ctx.failure.name}: ${FAILURES[ctx.failure.code] ?? "동기화하지 못했어요. 잠시 뒤 다시 해 주세요."}`,
    },
  },
  sections: {
    hosts: (ctx) => ({ id: "hosts", title: "", items: ctx.hosts.map(hostRow) }),
  },
};
