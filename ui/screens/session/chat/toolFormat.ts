import type { AgentEntry, ToolCall, ToolStatus, ToolTarget } from "../../../services/agents";
import type { ChatFoldSettingKey } from "../../../shared/interactions/menus";

export type ToolEntry = Extract<AgentEntry, { kind: "tool" }>;

export type DisplayItem =
  | { kind: "entry"; entry: AgentEntry }
  | { kind: "group"; entries: ToolEntry[] };

export type ToolDisplayMode = "show" | "fold" | "hide";

export interface ToolFoldPrefs {
  thought: ToolDisplayMode;
  read: ToolDisplayMode;
  search: ToolDisplayMode;
  edit: ToolDisplayMode;
  execute: ToolDisplayMode;
  other: ToolDisplayMode;
}

export const DEFAULT_TOOL_FOLD: ToolFoldPrefs = {
  thought: "fold",
  read: "fold",
  search: "fold",
  edit: "fold",
  execute: "fold",
  other: "fold",
};

export interface FormattedTool {
  title: string;
  rawTitle: string;
  docLabels: string[];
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

/** The first `max` names, then how many more: `a, b, c 외 2`. */
function listed(names: readonly string[], max: number): string {
  const extra = names.length > max ? ` 외 ${names.length - max}` : "";
  return names.slice(0, max).join(", ") + extra;
}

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

/** Display mode for a tool call of `kind` according to user settings. */
export function toolDisplayMode(kind: string | undefined, prefs: ToolFoldPrefs = DEFAULT_TOOL_FOLD): ToolDisplayMode {
  switch (kind?.toLowerCase()) {
    case "read": return prefs.read;
    case "search": return prefs.search;
    case "edit": return prefs.edit;
    case "execute": return prefs.execute;
    default: return prefs.other;
  }
}

/** Whether a tool call of `kind` should be grouped and folded according to user settings. */
export function isToolFolded(kind: string | undefined, prefs: ToolFoldPrefs = DEFAULT_TOOL_FOLD): boolean {
  return toolDisplayMode(kind, prefs) === "fold";
}

function targetText(target: ToolTarget): { label: string; docLabels: string[]; isDoc: boolean } {
  switch (target.scope) {
    case "doc":
      return { label: listed(target.ids, 3), docLabels: target.ids, isDoc: true };
    case "message":
      return { label: `메시지/${target.rel}`, docLabels: [], isDoc: false };
    case "workspace_path":
      return { label: target.rel, docLabels: [], isDoc: false };
  }
}

/** Renders a tool call's display title from the backend-resolved `ToolTarget` key, with zero regexes. */
export function formatToolEntry(call: ToolCall, target?: ToolTarget): FormattedTool {
  const rawTitle = call.title || call.name || "도구 호출";
  if (!target) {
    return { title: rawTitle, rawTitle, docLabels: [], isDoc: false };
  }
  const { label, docLabels, isDoc } = targetText(target);
  // A document read with `xhana read` is a read, whatever tool ran the command.
  const kind = target.scope === "doc" ? "read" : call.kind?.toLowerCase();
  const verb = kind ? TOOL_KIND_LABEL[kind] : undefined;
  const title = verb ? `${verb} · ${label}` : label;
  return { title, rawTitle, docLabels, isDoc };
}

/**
 * Bundles runs of 2+ consecutive foldable tool calls into one group.
 * Hidden thoughts and hidden tools are omitted; visible thoughts and unfolded tools stay outside groups.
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
    if (entry.kind === "thought") {
      if (prefs.thought === "hide") continue;
      flush();
      out.push({ kind: "entry", entry });
    } else if (entry.kind === "tool") {
      const mode = toolDisplayMode(entry.call.kind, prefs);
      if (mode === "hide") continue;
      if (mode === "fold") {
        run.push(entry);
      } else {
        flush();
        out.push({ kind: "entry", entry });
      }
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
    for (const name of formatted.docLabels) {
      if (!docNames.includes(name)) docNames.push(name);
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
    title = docNames.length > 0 ? `문서 읽기 · ${listed(docNames, 3)}` : "문서 읽기";
  } else {
    const parts: string[] = [];
    for (const [k, n] of kindCounts) {
      const label = TOOL_KIND_LABEL[k] ?? "도구";
      parts.push(`${label} ${n}`);
    }
    const summary = parts.join(" · ");
    if (docNames.length > 0) {
      title = `${summary} (${listed(docNames, 2)})`;
    } else {
      title = summary;
    }
  }

  return { status, statusLabel, title, count: entries.length };
}
