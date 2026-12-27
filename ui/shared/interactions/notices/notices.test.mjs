import assert from "node:assert/strict";
import test from "node:test";
import { clearNotice, NOTICE_SLOTS, noticeFor, pauseNotice, postNotice, resetNotices } from "./index.ts";

test.afterEach(() => resetNotices());

test("declared slots separate chip, inline, and overlay modes", () => {
  assert.equal(NOTICE_SLOTS.global.mode, "chip");
  assert.equal(NOTICE_SLOTS.terminal.mode, "inline");
  assert.equal(NOTICE_SLOTS.git.mode, "overlay");
  assert.equal(NOTICE_SLOTS.git.autoDismissMs, 5_000);
});

test("postNotice stores summary and detail per slot and scope without cross-talk", () => {
  postNotice({ slot: "global", id: "import", tone: "info", summary: "2개 추가", detail: "같은 이름은 번호로 구분합니다." });
  postNotice({ slot: "terminal", scope: "t1", id: "shell", tone: "error", summary: "셸 실패", detail: "EIO" });
  postNotice({ slot: "terminal", scope: "t2", id: "shell", tone: "info", summary: "종료됨" });

  assert.equal(noticeFor("global")?.summary, "2개 추가");
  assert.equal(noticeFor("global")?.detail, "같은 이름은 번호로 구분합니다.");
  assert.equal(noticeFor("terminal", "t1")?.summary, "셸 실패");
  assert.equal(noticeFor("terminal", "t1")?.detail, "EIO");
  assert.equal(noticeFor("terminal", "t2")?.summary, "종료됨");
  assert.equal(noticeFor("terminal", "t3"), undefined);
});

test("clearNotice respects matching id and ignores mismatched id", () => {
  postNotice({ slot: "global", id: "a", summary: "첫 알림" });
  clearNotice("global", undefined, "b");
  assert.equal(noticeFor("global")?.id, "a");

  clearNotice("global", undefined, "a");
  assert.equal(noticeFor("global"), undefined);
});

test("autoDismissMs clears notice automatically unless paused for detail inspection", async () => {
  postNotice({ slot: "global", id: "temp", summary: "잠깐 안내", detail: "상세 내용", autoDismissMs: 30 });
  pauseNotice("global", undefined, true);
  await new Promise(r => setTimeout(r, 50));
  assert.equal(noticeFor("global")?.id, "temp");

  pauseNotice("global", undefined, false);
  await new Promise(r => setTimeout(r, 60));
  assert.equal(noticeFor("global"), undefined);
});

test("notices with an action stay until dismissed or cleared", async () => {
  postNotice({
    slot: "global",
    id: "act",
    summary: "재시도 필요",
    action: { label: "다시 시도", run: () => {} },
    autoDismissMs: 20,
  });
  await new Promise(r => setTimeout(r, 50));
  assert.equal(noticeFor("global")?.id, "act");
});
