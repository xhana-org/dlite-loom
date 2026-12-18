import type { ToolCall, ToolContent } from "../../../services/agents";
import { formatToolEntry, summarizeGroup, type DisplayItem, type ToolEntry } from "./toolFormat.ts";

const TOOL_STATUS: Record<string, string> = {
  pending: "대기",
  in_progress: "실행 중",
  completed: "완료",
  failed: "실패",
};

export interface CopyBlock {
  blockId: number;
  itemIndices: number[];
}

export type CopyBlockPos = "single" | "first" | "middle" | "last";

export interface CopyItemPlacement {
  blockId: number;
  pos: CopyBlockPos;
}

/** Whether a display item in a turn is part of the agent's response that can be selectively copied. */
export function isSelectableItem(item: DisplayItem): boolean {
  if (item.kind === "group") return true;
  return item.entry.kind !== "user" && item.entry.kind !== "end" && item.entry.kind !== "new_session";
}

/**
 * Groups response items into selectable blocks:
 * collapsed one-line items attach to the next expanded section (or the previous block if none follows),
 * so users don't have to toggle individual collapsed rows one by one.
 */
export function buildCopyBlocks(items: readonly { itemIndex: number; expanded: boolean }[]): CopyBlock[] {
  const blocks: CopyBlock[] = [];
  let pendingCollapsed: number[] = [];

  for (const { itemIndex, expanded } of items) {
    if (!expanded) {
      pendingCollapsed.push(itemIndex);
      continue;
    }
    blocks.push({ blockId: blocks.length, itemIndices: [...pendingCollapsed, itemIndex] });
    pendingCollapsed = [];
  }

  if (pendingCollapsed.length > 0) {
    if (blocks.length > 0) {
      blocks[blocks.length - 1]!.itemIndices.push(...pendingCollapsed);
    } else {
      blocks.push({ blockId: 0, itemIndices: pendingCollapsed });
    }
  }

  return blocks;
}

/** Maps each display item index to its block ID and visual position within that block. */
export function indexCopyBlocks(blocks: readonly CopyBlock[]): Map<number, CopyItemPlacement> {
  const map = new Map<number, CopyItemPlacement>();
  for (const block of blocks) {
    const len = block.itemIndices.length;
    for (let i = 0; i < len; i++) {
      const pos: CopyBlockPos =
        len === 1 ? "single" : i === 0 ? "first" : i === len - 1 ? "last" : "middle";
      map.set(block.itemIndices[i]!, { blockId: block.blockId, pos });
    }
  }
  return map;
}

/** Builds copy blocks containing only the agent's text replies (`message` entries) for default copy. */
export function buildReplyCopyBlocks(items: readonly DisplayItem[]): CopyBlock[] {
  const blocks: CopyBlock[] = [];
  for (let i = 0; i < items.length; i++) {
    const item = items[i]!;
    if (item.kind === "entry" && item.entry.kind === "message" && item.entry.text.length > 0) {
      blocks.push({ blockId: blocks.length, itemIndices: [i] });
    }
  }
  return blocks;
}

/** Collects display item indices belonging to the given blocks. */
export function collectBlockItemIndices(blocks: readonly CopyBlock[]): Set<number> {
  const indices = new Set<number>();
  for (const block of blocks) {
    for (const idx of block.itemIndices) indices.add(idx);
  }
  return indices;
}

function stringifyUnknown(value: unknown): string {
  return typeof value === "string" ? value : JSON.stringify(value, null, 2);
}

function formatToolPartText(part: ToolContent): string {
  switch (part.type) {
    case "diff":
      return `${part.path}\n${part.newText}`;
    case "content":
      return part.content.text ?? stringifyUnknown(part.content);
    case "terminal":
      return `터미널 출력 ${part.terminalId}`;
  }
}

function formatToolDetailText(call: ToolCall): string {
  const sections: string[] = [];
  if (call.locations?.length) {
    sections.push(
      call.locations.map((at) => (at.line != null ? `${at.path}:${at.line}` : at.path)).join("\n"),
    );
  }
  const contents = call.content ?? [];
  for (const part of contents) {
    const formatted = formatToolPartText(part).trim();
    if (formatted) sections.push(formatted);
  }
  if (!contents.length && call.rawInput != null) {
    const raw = stringifyUnknown(call.rawInput).trim();
    if (raw) sections.push(raw);
  }
  return sections.join("\n");
}

function formatToolHeader(entry: ToolEntry): string {
  const status = entry.call.status ?? "pending";
  const statusLabel = TOOL_STATUS[status] ?? status;
  const formatted = formatToolEntry(entry.call, entry.target);
  const kindSuffix = entry.call.kind ? ` (${entry.call.kind})` : "";
  return `${statusLabel} ${formatted.title}${kindSuffix}`;
}

function isDetailsOpen(element: HTMLElement | null | undefined, fallback = true): boolean {
  if (!element) return fallback;
  const details = element.querySelector(":scope > details");
  return details instanceof HTMLDetailsElement ? details.open : true;
}

/** Formats a single display item for selective copy, preserving Markdown newlines and respecting folded state. */
export function formatDisplayItemForCopy(item: DisplayItem, element?: HTMLElement | null): string {
  if (item.kind === "group") {
    const summary = summarizeGroup(item.entries);
    const header = `${summary.statusLabel} ${summary.title} (${summary.count}건)`;
    if (!isDetailsOpen(element, false)) return header;

    const childArticles = element
      ? Array.from(element.querySelectorAll<HTMLElement>(":scope > details > div > article"))
      : [];
    const childTexts = item.entries.map((entry, idx) =>
      formatDisplayItemForCopy({ kind: "entry", entry }, childArticles[idx]),
    );
    return [header, ...childTexts.filter(Boolean)].join("\n");
  }

  const { entry } = item;
  switch (entry.kind) {
    case "message":
      return entry.text;
    case "thought": {
      if (!isDetailsOpen(element, true)) return "생각";
      return entry.text ? `생각\n${entry.text}` : "생각";
    }
    case "tool": {
      const header = formatToolHeader(entry);
      if (!isDetailsOpen(element, false)) return header;
      const detail = formatToolDetailText(entry.call);
      return detail ? `${header}\n${detail}` : header;
    }
    case "plan":
      return entry.entries
        .map((step) => `- [${step.status ?? "pending"}] ${step.content}`)
        .join("\n");
    case "content": {
      const block = entry.block as { type?: string; text?: string; uri?: string; name?: string };
      if (block.type === "image") return "";
      if (typeof block.text === "string") return block.text;
      if (block.uri) return block.name ? `${block.name} (${block.uri})` : block.uri;
      return stringifyUnknown(block);
    }
    default:
      return "";
  }
}

/** Joins selected display items in order, keeping consecutive one-line summaries compact and separating multi-line blocks. */
export function collectSelectedCopyText(
  items: readonly DisplayItem[],
  selectedItemIndices: ReadonlySet<number>,
  itemElements: ReadonlyMap<number, HTMLElement> = new Map(),
): string {
  const chunks: { text: string; singleLine: boolean }[] = [];
  for (let i = 0; i < items.length; i++) {
    if (!selectedItemIndices.has(i)) continue;
    const text = formatDisplayItemForCopy(items[i]!, itemElements.get(i)).trim();
    if (!text) continue;
    chunks.push({ text, singleLine: !text.includes("\n") });
  }
  if (!chunks.length) return "";
  let out = chunks[0]!.text;
  for (let i = 1; i < chunks.length; i++) {
    const prev = chunks[i - 1]!;
    const curr = chunks[i]!;
    out += (prev.singleLine && curr.singleLine ? "\n" : "\n\n") + curr.text;
  }
  return out;
}
