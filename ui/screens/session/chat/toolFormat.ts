import type { AgentEntry, DocKind, ToolCall, ToolStatus, ToolTarget } from "../../../services/agents";
import type { ChatFoldSettingKey } from "../../../shared/interactions/menus";

export type ToolEntry = Extract<AgentEntry, { kind: "tool" }>;

export type DisplayItem =
  | { kind: "entry"; entry: AgentEntry }
  | { kind: "group"; entries: ToolEntry[] };

export interface ToolFoldPrefs {
  read: boolean;
  search: boolean;
  edit: boolean;
  execute: boolean;
  other: boolean;
}

export const DEFAULT_TOOL_FOLD: ToolFoldPrefs = {
  read: true,
  search: true,
  edit: true,
  execute: true,
  other: true,
};

export interface FormattedTool {
  title: string;
  rawTitle: string;
  docLabel: string | null;
  isDoc: boolean;
}

export interface GroupSummary {
  status: ToolStatus | "partial";
  statusLabel: string;
  title: string;
  count: number;
}

const TOOL_KIND_LABEL: Record<string, string> = {
  read: "읽기",
  search: "검색",
  edit: "수정",
  delete: "삭제",
  move: "이동",
  execute: "실행",
  fetch: "요청",
  think: "생각",
};

const DOC_KIND_LABEL: Record<DocKind, string> = {
  entry: "엔트리",
  role: "역할",
  agent: "에이전트",
  skill: "스킬",
  docs: "문서",
  script: "스크립트",
  wiring: "배선",
};

/** Maps a tool call `kind` to its `settingsCatalog` fold setting key. */
export function foldSettingKeyForToolKind(kind: string | undefined): ChatFoldSettingKey {
  switch (kind?.toLowerCase()) {
    case "read": return "chat.foldRead";
    case "search": return "chat.foldSearch";
    case "edit": return "chat.foldEdit";
    case "execute": return "chat.foldExecute";
    default: return "chat.foldOther";
  }
}

/** Unique fold setting keys represented by a tool group, in first-seen order. */
export function foldSettingKeysForGroup(entries: readonly ToolEntry[]): ChatFoldSettingKey[] {
  const keys: ChatFoldSettingKey[] = [];
  for (const item of entries) {
    const key = foldSettingKeyForToolKind(item.call.kind);
    if (!keys.includes(key)) keys.push(key);
  }
  return keys;
}

/** Whether a tool call of `kind` should be grouped and folded according to user settings. */
export function isToolFolded(kind: string | undefined, prefs: ToolFoldPrefs = DEFAULT_TOOL_FOLD): boolean {
  switch (kind?.toLowerCase()) {
    case "read": return prefs.read;
    case "search": return prefs.search;
    case "edit": return prefs.edit;
    case "execute": return prefs.execute;
    default: return prefs.other;
  }
}

function targetText(target: ToolTarget): { label: string; docLabel: string | null; isDoc: boolean } {
  switch (target.scope) {
    case "published_root":
      return { label: "스킬 폴더", docLabel: null, isDoc: true };
    case "published_doc": {
      const kindLabel = DOC_KIND_LABEL[target.doc_kind];
      return { label: `${target.name} ${kindLabel}`, docLabel: target.name, isDoc: true };
    }
    case "published_path":
      return { label: target.rel, docLabel: null, isDoc: true };
    case "message":
      return { label: `메시지/${target.rel}`, docLabel: null, isDoc: false };
    case "workspace_doc":
      return { label: `${target.name} ${DOC_KIND_LABEL.docs}`, docLabel: target.name, isDoc: true };
    case "workspace_path":
      return { label: target.rel, docLabel: null, isDoc: false };
  }
}

/** Renders a tool call's display title from the backend-resolved `ToolTarget` key, with zero regexes. */
export function formatToolEntry(call: ToolCall, target?: ToolTarget): FormattedTool {
  const rawTitle = call.title || call.name || "도구 호출";
  if (!target) {
    return { title: rawTitle, rawTitle, docLabel: null, isDoc: false };
  }
  const { label, docLabel, isDoc } = targetText(target);
  const verb = call.kind ? TOOL_KIND_LABEL[call.kind.toLowerCase()] : undefined;
  const title = verb ? `${verb} · ${label}` : label;
  return { title, rawTitle, docLabel, isDoc };
}

/**
 * Bundles runs of 2+ consecutive foldable tool calls into one group.
 * Thoughts and tool kinds marked as unfolded exceptions always stay outside groups.
 */
export function groupEntries(entries: readonly AgentEntry[], prefs: ToolFoldPrefs = DEFAULT_TOOL_FOLD): DisplayItem[] {
  const out: DisplayItem[] = [];
  let run: ToolEntry[] = [];

  const flush = () => {
    if (!run.length) return;
    if (run.length === 1) {
      out.push({ kind: "entry", entry: run[0]! });
    } else {
      out.push({ kind: "group", entries: run });
    }
    run = [];
  };

  for (const entry of entries) {
    if (entry.kind === "tool" && isToolFolded(entry.call.kind, prefs)) {
      run.push(entry);
    } else {
      flush();
      out.push({ kind: "entry", entry });
    }
  }
  flush();
  return out;
}

/** Summarizes a collapsed tool group into a single scannable line. */
export function summarizeGroup(entries: readonly ToolEntry[]): GroupSummary {
  let activeTool: FormattedTool | null = null;
  let pending = 0;
  let failed = 0;
  let completed = 0;
  let docTools = 0;
  const docNames: string[] = [];
  const kindCounts = new Map<string, number>();

  for (const item of entries) {
    const st = item.call.status ?? "pending";
    const formatted = formatToolEntry(item.call, item.target);
    if (st === "in_progress" || st === "pending") {
      pending++;
      activeTool = formatted;
    } else if (st === "failed") {
      failed++;
    } else {
      completed++;
    }
    if (formatted.isDoc) docTools++;
    if (formatted.docLabel && !docNames.includes(formatted.docLabel)) {
      docNames.push(formatted.docLabel);
    }
    const kindKey = item.call.kind?.toLowerCase() ?? "other";
    kindCounts.set(kindKey, (kindCounts.get(kindKey) ?? 0) + 1);
  }

  let status: GroupSummary["status"];
  let statusLabel: string;
  if (pending > 0) {
    status = "in_progress";
    statusLabel = "실행 중";
  } else if (failed > 0 && completed === 0) {
    status = "failed";
    statusLabel = "실패";
  } else if (failed > 0) {
    status = "partial";
    statusLabel = "일부 실패";
  } else {
    status = "completed";
    statusLabel = "완료";
  }

  let title: string;
  if (activeTool) {
    title = activeTool.title;
  } else if (entries.length > 0 && docTools === entries.length) {
    const shown = docNames.slice(0, 3).join(", ");
    const extra = docNames.length > 3 ? ` 외 ${docNames.length - 3}` : "";
    title = shown ? `문서 읽기 · ${shown}${extra}` : "문서 읽기";
  } else {
    const parts: string[] = [];
    for (const [k, n] of kindCounts) {
      const label = TOOL_KIND_LABEL[k] ?? "도구";
      parts.push(`${label} ${n}`);
    }
    const summary = parts.join(" · ");
    if (docNames.length > 0) {
      const shown = docNames.slice(0, 2).join(", ");
      const extra = docNames.length > 2 ? ` 외 ${docNames.length - 2}` : "";
      title = `${summary} (${shown}${extra})`;
    } else {
      title = summary;
    }
  }

  return { status, statusLabel, title, count: entries.length };
}
