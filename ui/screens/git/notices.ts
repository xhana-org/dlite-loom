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
};
