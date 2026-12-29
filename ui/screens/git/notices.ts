import type { NoticeInput } from "../../shared/interactions/notices";
import { asProblem, problemText } from "../../shared/gitFormat";

// Git 영역의 알림 문구 명세.

export const gitNotices = {
  problem(error: unknown): NoticeInput {
    const parsed = asProblem(error);
    const detail = parsed.code === "GIT_REFUSED" && parsed.detail ? parsed.detail : undefined;
    const summary = detail ? "git이 요청을 거절했어요." : problemText(parsed);
    return { slot: "git", id: "git", tone: "error", summary, detail };
  },
  /** The changes take too long to read: no more on its own until `retry` gets through. */
  paused(retry: () => void): NoticeInput {
    return {
      slot: "git", id: "git", tone: "warn", summary: "변경이 많아 자동 새로 고침을 멈췄어요.",
      action: { label: "다시 시도", run: retry }, autoDismissMs: 0,
    };
  },
  /** `inTerminal`: the same fetch in an app terminal, where git can ask the user to sign in. */
  fetchProblem(error: unknown, inTerminal: () => void): NoticeInput {
    const parsed = asProblem(error);
    const refused = parsed.code === "GIT_REFUSED";
    const summary = refused ? "원격을 확인하지 못했어요. 네트워크나 로그인 상태를 확인하세요."
      : parsed.code === "GIT_TIMEOUT" ? "원격 저장소가 제때 답하지 않았어요." : problemText(parsed);
    return {
      slot: "git", id: "git-fetch", tone: "error", summary, detail: refused ? parsed.detail ?? undefined : undefined,
      action: refused || parsed.code === "GIT_TIMEOUT" ? { label: "터미널에서 로그인", run: inTerminal } : undefined,
    };
  },
};
