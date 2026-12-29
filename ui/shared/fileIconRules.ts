/**
 * Pure file/folder icon rule parser, compiler, and matcher.
 * Built-in defaults live in `ui/shared/assets/file-icons/defaults.json` so adding an icon
 * requires only dropping `<id>.svg` and adding a line to that JSON file.
 */
import defaultsJson from "./assets/file-icons/defaults.json" with { type: "json" };

export type FileIconRuleMap = Record<string, string>;

export const DEFAULT_FILE_RULE = "default:file";
export const DEFAULT_FOLDER_RULE = "default:folder";
export const DEFAULT_FOLDER_OPEN_RULE = "default:folder-open";

export type FallbackSlot = "file" | "folder" | "folder-open";

export interface CompiledIconRule {
  pattern: string;
  icon: string;
  /** Non-null for `default:*` rules that only apply when no specific rule or built-in mapping matches. */
  fallback?: FallbackSlot;
  /** True when the rule ends with `/` (folder + all descendant folders). */
  subtree: boolean;
  /** True when the pattern matches against normalized path segments instead of basename only. */
  pathScoped: boolean;
  /** Higher means more specific (e.g. `*.css.ts` beats `*.ts`). */
  specificity: number;
  regex: RegExp;
}

const DEFAULT_EXACT_FILES = new Map<string, string>();
const DEFAULT_PREFIXES: [string, string][] = [];
const DEFAULT_COMPOUND_SUFFIXES: [string, string][] = [];
const DEFAULT_EXTENSIONS = new Map<string, string>();
const DEFAULT_FOLDERS = new Map<string, string>();

// Index defaults.json once at module load into O(1) maps + ordered suffix/prefix lists.
for (const [rawPattern, icon] of Object.entries(defaultsJson.files)) {
  const key = rawPattern.trim().toLowerCase();
  if (!key || !icon) continue;
  if (key.startsWith("*.")) {
    const suffix = key.slice(1); // includes leading dot
    if (suffix.indexOf(".", 1) !== -1) {
      DEFAULT_COMPOUND_SUFFIXES.push([suffix, icon]);
    } else {
      DEFAULT_EXTENSIONS.set(suffix.slice(1), icon);
    }
  } else if (key.endsWith("*") && !key.slice(0, -1).includes("*")) {
    DEFAULT_PREFIXES.push([key.slice(0, -1), icon]);
  } else {
    DEFAULT_EXACT_FILES.set(key, icon);
  }
}
DEFAULT_COMPOUND_SUFFIXES.sort((a, b) => b[0].length - a[0].length);
DEFAULT_PREFIXES.sort((a, b) => b[0].length - a[0].length);

for (const [rawFolder, icon] of Object.entries(defaultsJson.folders)) {
  const key = rawFolder.trim().toLowerCase();
  if (key && icon) DEFAULT_FOLDERS.set(key, icon);
}

/** Normalizes slashes and trims trailing slashes for consistent matching across Windows and POSIX paths. */
export function normalizeIconPath(path: string): string {
  return path.replace(/\\/g, "/").replace(/\/+$/, "");
}

function baseNameOf(normalizedPath: string): string {
  const slash = normalizedPath.lastIndexOf("/");
  return slash >= 0 ? normalizedPath.slice(slash + 1) : normalizedPath;
}

/** Parses `appearance.fileIcons` JSON string safely; invalid or non-object payloads yield `{}`. */
export function parseFileIconRules(raw: string | null | undefined): FileIconRuleMap {
  if (!raw || !raw.trim()) return {};
  try {
    const parsed = JSON.parse(raw);
    if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) return {};
    const out: FileIconRuleMap = {};
    for (const [k, v] of Object.entries(parsed)) {
      const key = k.trim();
      if (key && typeof v === "string" && v.trim()) {
        out[key] = v.trim();
      }
    }
    return out;
  } catch {
    return {};
  }
}

/** Serializes rule map into compact single-line JSON (empty string when no rules remain). */
export function serializeFileIconRules(rules: FileIconRuleMap): string {
  const entries = Object.entries(rules).filter(([k, v]) => k.trim() && v.trim());
  if (entries.length === 0) return "";
  return JSON.stringify(Object.fromEntries(entries));
}

function globToRegexSource(glob: string): string {
  let out = "";
  for (let i = 0; i < glob.length; i++) {
    const ch = glob[i]!;
    if (ch === "*") {
      if (glob[i + 1] === "*") {
        i++;
        out += ".*";
      } else {
        out += "[^/]*";
      }
    } else if (ch === "?") {
      out += "[^/]";
    } else if (/[.+^${}()|[\]\\]/.test(ch)) {
      out += `\\${ch}`;
    } else {
      out += ch;
    }
  }
  return out;
}

/** Compiles user rules once per policy change, sorted from most specific to least specific. */
export function compileFileIconRules(rules: FileIconRuleMap): CompiledIconRule[] {
  const compiled: CompiledIconRule[] = [];
  for (const [rawPattern, icon] of Object.entries(rules)) {
    const trimmed = rawPattern.trim();
    if (!trimmed || !icon) continue;

    // Reserved fallback keys for unmapped default icons (`default:file`, `default:folder`, `default:folder-open`).
    const lowerKey = trimmed.toLowerCase();
    if (lowerKey === DEFAULT_FILE_RULE || lowerKey === DEFAULT_FOLDER_RULE || lowerKey === DEFAULT_FOLDER_OPEN_RULE) {
      const fallback: FallbackSlot =
        lowerKey === DEFAULT_FILE_RULE ? "file" : lowerKey === DEFAULT_FOLDER_OPEN_RULE ? "folder-open" : "folder";
      compiled.push({
        pattern: lowerKey,
        icon,
        fallback,
        subtree: false,
        pathScoped: false,
        specificity: -1,
        regex: /(?!)/,
      });
      continue;
    }

    // Advanced `/regex/` literal syntax (preserve backslashes before normalizing glob paths)
    if (trimmed.length >= 3 && trimmed.startsWith("/") && trimmed.endsWith("/")) {
      try {
        compiled.push({
          pattern: trimmed,
          icon,
          subtree: false,
          pathScoped: true,
          specificity: trimmed.length,
          regex: new RegExp(trimmed.slice(1, -1), "i"),
        });
      } catch {
        // Ignore invalid user regexes instead of breaking icon resolution.
      }
      continue;
    }

    const pattern = trimmed.replace(/\\/g, "/");

    const subtree = pattern.endsWith("/");
    const body = subtree ? pattern.replace(/\/+$/, "") : pattern;
    if (!body) continue;

    const pathScoped = subtree || body.includes("/");
    const globSrc = globToRegexSource(body);
    const regex = subtree
      ? new RegExp(`(?:^|/)${globSrc}(?:/.*)?$`, "i")
      : pathScoped
        ? new RegExp(`(?:^|/)${globSrc}$`, "i")
        : new RegExp(`^${globSrc}$`, "i");

    // Count non-wildcard characters as specificity so `*.css.ts` naturally beats `*.ts`.
    const specificity = body.replace(/[*?]/g, "").length + (pathScoped ? 1 : 0);
    compiled.push({ pattern, icon, subtree, pathScoped, specificity, regex });
  }

  return compiled.sort((a, b) => b.specificity - a.specificity);
}

/** Resolves the specific icon id (user rules or `defaults.json`), or `null` if the item falls back to a default icon. */
function matchSpecificIcon(
  path: string,
  folder: boolean,
  compiledRules: readonly CompiledIconRule[],
): string | null {
  const norm = normalizeIconPath(path);
  const name = baseNameOf(norm);
  const lowerName = name.toLowerCase();

  for (const rule of compiledRules) {
    if (rule.fallback) continue;
    if (rule.subtree && !folder) continue;
    const target = rule.pathScoped ? norm : name;
    if (rule.regex.test(target)) return rule.icon;
  }

  if (folder) {
    return DEFAULT_FOLDERS.get(lowerName) ?? null;
  }

  const exact = DEFAULT_EXACT_FILES.get(lowerName);
  if (exact) return exact;

  for (const [prefix, icon] of DEFAULT_PREFIXES) {
    if (lowerName.startsWith(prefix)) return icon;
  }

  const firstDot = lowerName.indexOf(".");
  const lastDot = lowerName.lastIndexOf(".");
  if (firstDot !== -1 && firstDot !== lastDot) {
    for (const [suffix, icon] of DEFAULT_COMPOUND_SUFFIXES) {
      if (lowerName.endsWith(suffix) && lowerName.length > suffix.length) return icon;
    }
  }

  if (lastDot > 0) {
    const ext = lowerName.slice(lastDot + 1);
    const byExt = DEFAULT_EXTENSIONS.get(ext);
    if (byExt) return byExt;
  }

  return null;
}

/** True when `path` has no specific user rule or built-in mapping and therefore renders with a default fallback icon. */
export function isDefaultFileIcon(
  path: string,
  folder: boolean,
  compiledRules: readonly CompiledIconRule[],
): boolean {
  return matchSpecificIcon(path, folder, compiledRules) === null;
}

/** Resolves the icon id for a file or folder given compiled user rules and built-in defaults. */
export function matchFileIcon(
  path: string,
  folder: boolean,
  open: boolean,
  compiledRules: readonly CompiledIconRule[],
): string {
  const specific = matchSpecificIcon(path, folder, compiledRules);
  if (specific) return specific;

  const slot: FallbackSlot = folder ? (open ? "folder-open" : "folder") : "file";
  const customDefault = compiledRules.find(r => r.fallback === slot);
  if (customDefault) return customDefault.icon;

  if (folder) return open ? "folder-open" : "folder";
  return "document";
}

/** Suggests a default one-line rule pattern when opening the icon picker from a file or folder. */
export function suggestIconPattern(path: string, folder: boolean): string {
  const norm = normalizeIconPath(path);
  const name = baseNameOf(norm);
  if (!name) return "";
  if (folder) return name;

  const lower = name.toLowerCase();
  if (DEFAULT_EXACT_FILES.has(lower)) return name;

  for (const [suffix] of DEFAULT_COMPOUND_SUFFIXES) {
    if (lower.endsWith(suffix) && lower.length > suffix.length) return `*${suffix}`;
  }

  const dot = name.lastIndexOf(".");
  if (dot > 0 && dot < name.length - 1) {
    return `*${name.slice(dot)}`;
  }
  return name;
}
