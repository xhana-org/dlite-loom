import type { GitFile } from "../../services/git";

export type TreeFolder = {
  kind: "folder";
  /** Full path key from repo root (e.g. "ui/screens/git"), stable across refreshes. */
  id: string;
  /** Compacted folder display label (e.g. "ui/screens/git"). */
  name: string;
  added: number;
  removed: number;
  hasStats: boolean;
  fileCount: number;
  /** All repository paths (including rename sources) under this folder, for bulk stage/unstage. */
  paths: string[];
  children: TreeEntry[];
};

export type TreeFile = {
  kind: "file";
  /** Display name inside its parent folder (basename, or "old → new" for same-folder renames). */
  name: string;
  file: GitFile;
};

export type TreeEntry = TreeFolder | TreeFile;

type MutableFolder = {
  segment: string;
  path: string;
  folders: Map<string, MutableFolder>;
  files: TreeFile[];
};

const compareName = (a: string, b: string) => a.localeCompare(b, undefined, { sensitivity: "base" });

function splitDirAndName(path: string): { dirs: string[]; name: string } {
  const parts = path.split("/").filter(Boolean);
  if (parts.length <= 1) return { dirs: [], name: path };
  return { dirs: parts.slice(0, -1), name: parts[parts.length - 1]! };
}

function displayFileName(file: GitFile, dirs: string[], name: string): string {
  if (!file.from) return name;
  const fromParts = splitDirAndName(file.from);
  if (fromParts.dirs.join("/") === dirs.join("/")) {
    return `${fromParts.name} → ${name}`;
  }
  return name;
}

function finalizeFolder(node: MutableFolder): TreeFolder {
  // Compact single-child folder chains (e.g. ui -> screens -> git => ui/screens/git).
  let current = node;
  let label = node.segment;
  while (current.files.length === 0 && current.folders.size === 1) {
    const onlyChild = current.folders.values().next().value!;
    label = `${label}/${onlyChild.segment}`;
    current = onlyChild;
  }

  const childFolders = [...current.folders.values()]
    .map(finalizeFolder)
    .sort((a, b) => compareName(a.name, b.name));
  const childFiles = [...current.files].sort((a, b) => compareName(a.name, b.name));
  const children: TreeEntry[] = [...childFolders, ...childFiles];

  let added = 0;
  let removed = 0;
  let hasStats = false;
  let fileCount = 0;
  const paths: string[] = [];

  for (const child of children) {
    if (child.kind === "folder") {
      added += child.added;
      removed += child.removed;
      if (child.hasStats) hasStats = true;
      fileCount += child.fileCount;
      paths.push(...child.paths);
    } else {
      const f = child.file;
      if (!f.binary && (f.added !== null || f.removed !== null)) {
        added += f.added ?? 0;
        removed += f.removed ?? 0;
        hasStats = true;
      }
      fileCount += f.inside ?? 1;
      if (f.from) paths.push(f.from);
      paths.push(f.path);
    }
  }

  return {
    kind: "folder",
    id: current.path,
    name: label,
    added,
    removed,
    hasStats,
    fileCount,
    paths,
    children,
  };
}

/** Build a compacted folder tree from flat git file entries, summing +/- line counts per folder. */
export function buildFileTree(files: readonly GitFile[]): TreeEntry[] {
  const root: MutableFolder = { segment: "", path: "", folders: new Map(), files: [] };

  for (const file of files) {
    const { dirs, name } = splitDirAndName(file.path);
    let cursor = root;
    let prefix = "";
    for (const dir of dirs) {
      prefix = prefix ? `${prefix}/${dir}` : dir;
      let next = cursor.folders.get(dir);
      if (!next) {
        next = { segment: dir, path: prefix, folders: new Map(), files: [] };
        cursor.folders.set(dir, next);
      }
      cursor = next;
    }
    const label = displayFileName(file, dirs, name.replace(/\/$/, ""));
    cursor.files.push({ kind: "file", name: file.inside == null ? label : label + "/", file });
  }

  const topFolders = [...root.folders.values()]
    .map(finalizeFolder)
    .sort((a, b) => compareName(a.name, b.name));
  const topFiles = [...root.files].sort((a, b) => compareName(a.name, b.name));
  return [...topFolders, ...topFiles];
}
