// Per-context file opening preference ("main" overlay vs "tab"), kept on this device.
// Loaded once into memory at module init so every file click is an O(1) memory lookup with zero I/O.

const STORAGE_KEY = "loom.fileOpenTarget";

export type FileOpenContext = "chat" | "terminal";
export type FileOpenTarget = "main" | "tab";

/** Single data source for context-menu labels and stored-value validation. */
export const FILE_OPEN_TARGETS = [
  { id: "main", label: "메인 화면에 열기" },
  { id: "tab", label: "새 탭으로 열기" },
] as const satisfies readonly { id: FileOpenTarget; label: string }[];

/** Default open target per active session context. */
export const DEFAULT_FILE_OPEN_TARGET: Record<FileOpenContext, FileOpenTarget> = {
  chat: "main",
  terminal: "tab",
};

type StoredTargets = Partial<Record<FileOpenContext, FileOpenTarget>>;

const isTarget = (v: unknown): v is FileOpenTarget => FILE_OPEN_TARGETS.some(t => t.id === v);

function readStored(): StoredTargets {
  const out: StoredTargets = {};
  try {
    const parsed = JSON.parse(globalThis.localStorage?.getItem(STORAGE_KEY) ?? "{}") as Record<string, unknown>;
    if (!parsed || typeof parsed !== "object") return out;
    for (const ctx of Object.keys(DEFAULT_FILE_OPEN_TARGET) as FileOpenContext[]) {
      const val = parsed[ctx];
      if (isTarget(val) && val !== DEFAULT_FILE_OPEN_TARGET[ctx]) out[ctx] = val;
    }
  } catch {}
  return out;
}

function writeStored(map: StoredTargets) {
  try {
    if (Object.keys(map).length === 0) globalThis.localStorage?.removeItem(STORAGE_KEY);
    else globalThis.localStorage?.setItem(STORAGE_KEY, JSON.stringify(map));
  } catch {}
}

/** Pure in-memory cache populated once at startup — zero storage reads on file open. */
let cached: StoredTargets = readStored();

/** Resolves the effective open target for `context` in O(1) without touching storage. */
export function fileOpenTarget(context: FileOpenContext): FileOpenTarget {
  return cached[context] ?? DEFAULT_FILE_OPEN_TARGET[context];
}

/** Updates and persists the open target for `context`. */
export function setFileOpenTarget(context: FileOpenContext, target: FileOpenTarget) {
  if (fileOpenTarget(context) === target) return;
  const next: StoredTargets = { ...cached };
  if (target === DEFAULT_FILE_OPEN_TARGET[context]) delete next[context];
  else next[context] = target;
  cached = next;
  writeStored(cached);
}
