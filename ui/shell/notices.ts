import type { NoticeInput } from "../shared/interactions/notices";

// 셸 영역(워크스페이스·탭·사이드바·문서 임포트)의 알림 문구 명세.

export const shellNotices = {
  exitHint: {
    slot: "global", id: "exit", tone: "info", summary: "뒤로가기를 한 번 더 누르면 앱을 종료합니다.",
    autoDismissMs: 0, dismissible: false,
  } satisfies NoticeInput,

  updateReady(version: string, open: () => void): NoticeInput {
    return { slot: "global", id: "update", summary: `새 버전 ${version}이 있어요.`, action: { label: "보기", run: open } };
  },

  workspaceFailure(error: unknown): NoticeInput {
    const summary =
      error === "STALE" ? "다른 기기가 먼저 변경해 최신 워크스페이스를 다시 불러옵니다."
        : error === "DENIED" ? "워크스페이스를 변경하려면 완전 권한이 필요합니다."
        : error === "BUSY" ? "PC가 사용 중입니다. 잠시 후 다시 시도하세요."
        : error === "UNCONFIRMED" ? "응답이 늦어 변경 결과를 확인하지 못했습니다. 다시 시도하기 전에 워크스페이스를 확인하세요."
        : "워크스페이스를 읽거나 저장할 수 없습니다.";
    return { slot: "global", id: "workspace", tone: error === "STALE" ? "info" : "error", summary };
  },

  workspaceLimit(max: number): NoticeInput {
    return {
      slot: "global",
      id: "limit",
      tone: "warn",
      summary: `워크스페이스는 최대 ${max}개까지 열 수 있어요.`,
      detail: "사용하지 않는 워크스페이스를 정리한 뒤 다시 시도하세요.",
    };
  },

  tabLimit(max: number): NoticeInput {
    return {
      slot: "global",
      id: "limit",
      tone: "warn",
      summary: `탭은 워크스페이스당 최대 ${max}개까지 열 수 있어요.`,
      detail: "다른 탭을 닫은 뒤 터미널을 다시 열어 주세요.",
    };
  },

  importFailed(): NoticeInput {
    return {
      slot: "global",
      id: "import",
      tone: "error",
      summary: "문서를 가져올 수 없습니다.",
      detail: "UTF-8 문서를 확인하세요. 한 번에 최대 32개, 합계 2 MiB까지 가능합니다.",
    };
  },

  importSuccess(count: number): NoticeInput {
    return {
      slot: "global",
      id: "import",
      tone: "info",
      summary: `${count}개 문서를 추가했습니다.`,
      detail: "같은 이름은 번호로 구분합니다.",
    };
  },

  folderPickFailed(): NoticeInput {
    return {
      slot: "global",
      id: "sidebar",
      tone: "error",
      summary: "폴더를 고르지 못했습니다.",
    };
  },
};
