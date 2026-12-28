import type { NoticeInput } from "../../shared/interactions/notices";
import { errors } from "./labels";

// 세션 영역(터미널·에이전트·컴포저)의 알림 문구 명세.

const resolveCode = (reason: unknown, fallback: string) => errors[String(reason)] ?? fallback;

export const sessionNotices = {
  // ── 터미널 셸 상태 (섹션 인라인) ───────────────────────────────────────────
  terminalShellFailed(tab: string, reason: unknown, shell: string, reconnect: () => void): NoticeInput {
    return {
      slot: "terminal",
      scope: tab,
      id: "shell",
      tone: "error",
      summary: "로컬 셸에 연결하지 못했습니다.",
      detail: reason === "shell"
        ? `'${shell || "자동"}' 셸을 찾지 못했습니다. 설정 > 터미널의 기본 셸에서 이름이나 전체 경로를 확인해 주세요.`
        : typeof reason === "string" && reason ? reason : undefined,
      action: { label: "다시 연결", run: reconnect },
    };
  },

  terminalShellEnded(tab: string, reconnect: () => void): NoticeInput {
    return {
      slot: "terminal",
      scope: tab,
      id: "shell",
      tone: "info",
      summary: "셸이 종료되었습니다.",
      action: { label: "다시 연결", run: reconnect },
    };
  },

  // ── 터미널 액션 오류 (전역 칩) ────────────────────────────────────────────
  terminalInputFailed(reason: unknown): NoticeInput {
    return { slot: "global", id: "terminal-action", tone: "error", summary: resolveCode(reason, "입력을 전달하지 못했습니다.") };
  },

  terminalQueueFull(): NoticeInput {
    return { slot: "global", id: "terminal-action", tone: "error", summary: errors.busy! };
  },

  terminalLinkFailed(reason: unknown, target: string): NoticeInput {
    return { slot: "global", id: "terminal-action", tone: "error", summary: resolveCode(reason, errors.link!), detail: target };
  },

  terminalDropFailed(reason: unknown): NoticeInput {
    return { slot: "global", id: "terminal-action", tone: "error", summary: resolveCode(reason, errors.drop!) };
  },

  dropZoneFailed(scope: "terminal" | "agent"): NoticeInput {
    return {
      slot: "global",
      id: scope === "terminal" ? "terminal-action" : "agent-action",
      tone: "error",
      summary: "파일 끌어놓기를 연결하지 못했습니다.",
    };
  },

  // ── 에이전트 액션 오류 (전역 칩) ──────────────────────────────────────────
  agentReadFailed(): NoticeInput {
    return { slot: "global", id: "agent-action", tone: "error", summary: "에이전트 세션을 읽지 못했습니다." };
  },

  agentRegistryFailed(): NoticeInput {
    return { slot: "global", id: "agent-action", tone: "error", summary: "에이전트 목록을 읽지 못했습니다." };
  },

  agentReconnectFailed(reason: unknown): NoticeInput {
    return { slot: "global", id: "agent-action", tone: "error", summary: resolveCode(reason, "에이전트에 다시 연결하지 못했습니다.") };
  },

  agentRoleUnpicked(): NoticeInput {
    return {
      slot: "global",
      id: "agent-role",
      tone: "info",
      summary: "역할을 선택해 주세요.",
      detail: "역할은 에이전트가 따를 지침과 함께 일할 상대를 정합니다. 역할 없이 쓰려면 단독 세션을 고르세요. 고른 역할은 다음 세션에도 이어집니다.",
    };
  },

  agentStartFailed(reason: unknown): NoticeInput {
    return { slot: "global", id: "agent-action", tone: "error", summary: resolveCode(reason, "에이전트를 시작하지 못했습니다.") };
  },

  pluginFailed(reason: unknown): NoticeInput {
    return { slot: "global", id: "plugin", tone: "error", summary: resolveCode(reason, "플러그인의 스크립트를 켜거나 끄지 못했습니다.") };
  },

  pluginReviewFailed(reason: unknown): NoticeInput {
    return { slot: "global", id: "plugin", tone: "error", summary: resolveCode(reason, "검토할 에이전트를 시작하지 못했습니다.") };
  },

  agentSendFailed(reason: unknown): NoticeInput {
    return { slot: "global", id: "agent-action", tone: "error", summary: resolveCode(reason, "메시지를 보내지 못했습니다.") };
  },

  agentCancelFailed(): NoticeInput {
    return { slot: "global", id: "agent-action", tone: "error", summary: "중단을 요청하지 못했습니다." };
  },

  agentAnswerFailed(reason?: unknown): NoticeInput {
    return { slot: "global", id: "agent-action", tone: "error", summary: reason !== undefined ? resolveCode(reason, "답을 보내지 못했습니다.") : "답을 보내지 못했습니다." };
  },

  agentAttachNeedsFolder(): NoticeInput {
    return { slot: "global", id: "agent-action", tone: "error", summary: errors.FOLDER! };
  },

  agentAttachTooLarge(): NoticeInput {
    return { slot: "global", id: "agent-action", tone: "error", summary: errors.SIZE! };
  },

  agentAttachFailed(reason?: unknown): NoticeInput {
    return { slot: "global", id: "agent-action", tone: "error", summary: reason !== undefined ? resolveCode(reason, errors.attach!) : errors.attach! };
  },

  agentLinkFailed(reason: unknown, target: string): NoticeInput {
    return { slot: "global", id: "agent-action", tone: "error", summary: resolveCode(reason, errors.link!), detail: target };
  },

  agentResetAlertFailed(): NoticeInput {
    return { slot: "global", id: "agent-action", tone: "error", summary: "리셋 알림을 예약하지 못했습니다." };
  },

  agentAutoRetryFailed(): NoticeInput {
    return { slot: "global", id: "agent-action", tone: "error", summary: "자동 재개 예약을 설정하지 못했습니다." };
  },

  accountSwitchFailed(reason: unknown): NoticeInput {
    return { slot: "global", id: "agent-action", tone: "error", summary: resolveCode(reason, "계정을 바꾸지 못했습니다.") };
  },

  agentMessage(summary: string): NoticeInput {
    return { slot: "global", id: "agent-action", tone: "error", summary };
  },
};
