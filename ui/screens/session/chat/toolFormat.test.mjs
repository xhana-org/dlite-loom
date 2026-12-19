import assert from "node:assert/strict";
import { test } from "node:test";
import { formatToolEntry, groupEntries, summarizeGroup } from "./toolFormat.ts";

test("formatToolEntry renders backend ToolTarget keys into localized display titles", () => {
  const entry = formatToolEntry(
    { title: "Read C:\\...\\SKILLs.yaml", kind: "read" },
    { scope: "published_doc", preset: "p-1", doc_kind: "entry", name: "기본 파이프라인", rel: "SKILLs.yaml" },
  );
  assert.equal(entry.title, "읽기 · 기본 파이프라인 엔트리");
  assert.equal(entry.docLabel, "기본 파이프라인");
  assert.equal(entry.isDoc, true);

  const skill = formatToolEntry(
    { title: "Read C:\\...\\delegate.md", kind: "read" },
    { scope: "published_doc", preset: "p-1", doc_kind: "skill", name: "작업 위임", rel: "orchestrator-skills/delegate.md" },
  );
  assert.equal(skill.title, "읽기 · 작업 위임 스킬");

  const missingPublished = formatToolEntry(
    { title: "Read C:\\...\\role\\orchestrator-skills\\delegate.md", kind: "read" },
    { scope: "published_path", preset: "p-1", rel: "role/orchestrator-skills/delegate.md" },
  );
  assert.equal(missingPublished.title, "읽기 · role/orchestrator-skills/delegate.md");
  assert.equal(missingPublished.isDoc, true);

  const findDir = formatToolEntry(
    { title: "Find `C:\\...\\p-1` `**/*`", kind: "search" },
    { scope: "published_root", preset: "p-1" },
  );
  assert.equal(findDir.title, "검색 · 스킬 폴더");

  const msg = formatToolEntry(
    { title: "Read C:\\...\\pear-report-test-md.md", kind: "read" },
    { scope: "message", rel: "pear-report-test-md.md" },
  );
  assert.equal(msg.title, "읽기 · 메시지/pear-report-test-md.md");

  const doc = formatToolEntry(
    { title: "Read E:\\...\\architecture.md", kind: "read" },
    { scope: "published_doc", preset: "p-1", doc_kind: "docs", name: "아키텍처", rel: "docs/architecture.md" },
  );
  assert.equal(doc.title, "읽기 · 아키텍처 문서");

  const wsFile = formatToolEntry(
    { title: "Read E:\\...\\Message.tsx", kind: "read" },
    { scope: "workspace_path", rel: "ui/screens/session/chat/Message.tsx" },
  );
  assert.equal(wsFile.title, "읽기 · ui/screens/session/chat/Message.tsx");

  const fallback = formatToolEntry({ title: "Find `*.md`", kind: "search" });
  assert.equal(fallback.title, "Find `*.md`");
});

test("groupEntries keeps thoughts outside groups and honors unfolded tool-kind exceptions", () => {
  const entries = [
    { kind: "user", text: "안녕" },
    { kind: "tool", id: "1", call: { title: "Read a", kind: "read", status: "completed" } },
    { kind: "tool", id: "2", call: { title: "Read b", kind: "read", status: "completed" } },
    { kind: "thought", text: "생각" },
    { kind: "tool", id: "3", call: { title: "Edit c", kind: "edit", status: "completed" } },
    { kind: "tool", id: "4", call: { title: "Read d", kind: "read", status: "completed" } },
    { kind: "tool", id: "5", call: { title: "Search e", kind: "search", status: "completed" } },
    { kind: "message", text: "최종 답" },
    { kind: "end", stop: "end_turn" },
  ];

  // Default: thoughts stay outside; consecutive tools (3,4,5) group together.
  const defaultGrouped = groupEntries(entries);
  assert.equal(defaultGrouped.length, 6);
  assert.equal(defaultGrouped[0].kind, "entry"); // user
  assert.equal(defaultGrouped[1].kind, "group"); // tools 1, 2
  assert.equal(defaultGrouped[1].entries.length, 2);
  assert.equal(defaultGrouped[2].kind, "entry"); // thought stays outside!
  assert.equal(defaultGrouped[2].entry.kind, "thought");
  assert.equal(defaultGrouped[3].kind, "group"); // tools 3, 4, 5
  assert.equal(defaultGrouped[3].entries.length, 3);
  assert.equal(defaultGrouped[4].kind, "entry"); // message
  assert.equal(defaultGrouped[5].kind, "entry"); // end

  // With edit unfolded (exception): edit stays outside as its own entry; tools 4,5 still group.
  const editUnfolded = groupEntries(entries, { read: true, search: true, edit: false, execute: true, other: true });
  assert.equal(editUnfolded.length, 7);
  assert.equal(editUnfolded[3].kind, "entry"); // edit ungrouped!
  assert.equal(editUnfolded[3].entry.id, "3");
  assert.equal(editUnfolded[4].kind, "group"); // tools 4, 5
  assert.equal(editUnfolded[4].entries.length, 2);
});

test("summarizeGroup reflects pure doc reads, partial failures, and live running tools", () => {
  const docRun = [
    {
      kind: "tool",
      id: "1",
      call: { kind: "read", status: "completed", title: "Read SKILLs.yaml" },
      target: { scope: "published_doc", preset: "p-1", doc_kind: "entry", name: "기본 파이프라인", rel: "SKILLs.yaml" },
    },
    {
      kind: "tool",
      id: "2",
      call: { kind: "read", status: "completed", title: "Read RoleOrchestrator.md" },
      target: { scope: "published_doc", preset: "p-1", doc_kind: "role", name: "오케스트레이터", rel: "role/RoleOrchestrator.md" },
    },
  ];
  const docSummary = summarizeGroup(docRun);
  assert.equal(docSummary.status, "completed");
  assert.equal(docSummary.statusLabel, "완료");
  assert.equal(docSummary.title, "문서 읽기 · 기본 파이프라인, 오케스트레이터");
  assert.equal(docSummary.count, 2);

  const partialRun = [
    ...docRun,
    { kind: "tool", id: "3", call: { kind: "search", status: "failed", title: "Find `*.md`" } },
  ];
  const partialSummary = summarizeGroup(partialRun);
  assert.equal(partialSummary.status, "partial");
  assert.equal(partialSummary.statusLabel, "일부 실패");
  assert.match(partialSummary.title, /읽기 2 · 검색 1/);

  const liveRun = [
    ...docRun,
    {
      kind: "tool",
      id: "4",
      call: { kind: "read", status: "in_progress", title: "Read delegate.md" },
      target: { scope: "published_doc", preset: "p-1", doc_kind: "skill", name: "작업 위임", rel: "orchestrator-skills/delegate.md" },
    },
  ];
  const liveSummary = summarizeGroup(liveRun);
  assert.equal(liveSummary.status, "in_progress");
  assert.equal(liveSummary.statusLabel, "실행 중");
  assert.equal(liveSummary.title, "읽기 · 작업 위임 스킬");
});
