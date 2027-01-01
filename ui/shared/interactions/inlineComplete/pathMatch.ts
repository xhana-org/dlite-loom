import type { InlineSuggestion } from "./types";

export interface PathEntry {
  name: string;
  isDir: boolean;
}

export interface ParsedPathToken {
  /** Text before the trailing path segment's query (includes the trailing `/`). */
  prefix: string;
  /** Directory part before the last `/` (e.g. `docs`, `docs/ui`, `./src`, `/etc`). */
  dir: string;
  /** Partial entry name typed after the last `/`. */
  query: string;
}

const STOP_CHARS = /[\s"'()[\]<>`]/;

/**
 * Extracts a trailing path token only after the user has typed at least one `/`.
 * Returns null for URLs, plain words without `/`, or a leading single-slash command (`/compact`).
 */
export function parsePathToken(text: string): ParsedPathToken | null {
  if (!text) return null;
  let start = text.length;
  while (start > 0 && !STOP_CHARS.test(text[start - 1]!)) start--;
  const token = text.slice(start);
  const lastSlash = token.lastIndexOf("/");
  if (lastSlash < 0) return null;
  if (token.includes("://")) return null;
  // A leading `/name` with no second slash is a slash command, not a filesystem path.
  if (start === 0 && lastSlash === 0) return null;

  const dir = token.slice(0, lastSlash);
  if (!dir && !token.startsWith("/")) return null;
  const query = token.slice(lastSlash + 1);
  return {
    prefix: text.slice(0, start + lastSlash + 1),
    dir: dir || "/",
    query,
  };
}

/** Resolves a parsed `dir` relative to `baseDir` (or keeps an absolute path as-is). */
export function resolveDirPath(baseDir: string | null, dir: string): string | null {
  if (/^[A-Za-z]:/.test(dir)) {
    return dir.length === 2 ? `${dir}/` : dir;
  }
  if (dir.startsWith("/")) return dir;
  if (!baseDir) return null;

  const useBackslash = baseDir.includes("\\") && !baseDir.includes("/");
  const sep = useBackslash ? "\\" : "/";
  const baseTrimmed = baseDir.replace(/[\\/]+$/, "");
  const winRoot = /^([A-Za-z]:)(.*)$/.exec(baseTrimmed);
  const root = winRoot ? winRoot[1]! : baseTrimmed.startsWith("/") ? "/" : "";
  const rest = winRoot ? winRoot[2]! : baseTrimmed.slice(root.length);
  const parts = rest.split(/[\\/]+/).filter(Boolean);

  for (const seg of dir.split("/")) {
    if (!seg || seg === ".") continue;
    if (seg === "..") {
      if (parts.length > 0) parts.pop();
    } else {
      parts.push(seg);
    }
  }

  if (root === "/") return "/" + parts.join("/");
  if (root) return parts.length ? `${root}${sep}${parts.join(sep)}` : `${root}${sep}`;
  return parts.join(sep) || ".";
}

/** Matches a parsed path token against a single directory's direct children (non-recursive). */
export function matchPathEntries(
  text: string,
  parsed: ParsedPathToken,
  entries: readonly PathEntry[],
): InlineSuggestion | null {
  if (!entries.length) return null;
  const { prefix, query } = parsed;
  const lower = query.toLowerCase();

  if (query) {
    const exact = entries.find(e => e.name.toLowerCase() === lower);
    if (exact) {
      if (!exact.isDir) return null;
      return {
        typed: text,
        completion: "/",
        accepted: `${prefix}${exact.name}/`,
      };
    }
    const hit = entries.find(e => e.name.toLowerCase().startsWith(lower));
    if (!hit) return null;
    return {
      typed: text,
      completion: hit.name.slice(query.length),
      accepted: hit.isDir ? `${prefix}${hit.name}/` : `${prefix}${hit.name}`,
    };
  }

  // Right after `/`: prefer visible entries over dotfiles so `docs/` suggests real content first.
  const hit = entries.find(e => !e.name.startsWith(".")) ?? entries[0];
  if (!hit) return null;
  return {
    typed: text,
    completion: hit.name,
    accepted: hit.isDir ? `${prefix}${hit.name}/` : `${prefix}${hit.name}`,
  };
}

/** Formats `filePath` relative to `baseDir` with `/` separators when inside it, else returns `filePath` as-is. */
export function formatRelativeOrAbsolutePath(filePath: string, baseDir: string | null): string {
  if (!filePath) return "";
  if (!baseDir) return filePath;

  const normFile = filePath.replace(/\\/g, "/");
  const normBase = baseDir.replace(/\\/g, "/").replace(/\/+$/, "");
  const isWin = /^[A-Za-z]:/.test(normBase);
  const prefix = `${normBase}/`;
  const matches = isWin
    ? normFile.toLowerCase().startsWith(prefix.toLowerCase())
    : normFile.startsWith(prefix);
  return matches ? normFile.slice(prefix.length) : filePath;
}

/** Suggests an open file's path (relative preferred, absolute fallback) at the end of the draft. */
export function matchFileSuggestion(
  text: string,
  filePath: string | null,
  baseDir: string | null,
): InlineSuggestion | null {
  if (!filePath) return null;
  const display = formatRelativeOrAbsolutePath(filePath, baseDir);
  if (!display) return null;
  if (text.includes(display) || (display !== filePath && text.includes(filePath))) return null;

  const completion = text && !/\s$/.test(text) ? ` ${display}` : display;
  return {
    typed: text,
    completion,
    accepted: `${text}${completion}`,
  };
}
