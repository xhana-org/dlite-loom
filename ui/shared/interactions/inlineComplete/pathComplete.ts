import { createSignal } from "solid-js";
import { hostFolders } from "../../../services/workspaces";
import { matchPathEntries, parsePathToken, resolveDirPath, type PathEntry } from "./pathMatch";
import type { InlineSuggestion } from "./types";

interface CacheSlot {
  entries: PathEntry[];
  expiresAt: number;
}

const HIT_TTL_MS = 15_000;
const MISS_TTL_MS = 5_000;
const MAX_CACHE_DIRS = 64;

/**
 * Low-overhead, non-recursive 1-level directory completer.
 * Fetches a single directory only when a `/` segment changes and caches its direct entries in memory.
 */
export function createPathCompleter(baseDir: () => string | null) {
  const cache = new Map<string, CacheSlot>();
  const pending = new Map<string, Promise<void>>();
  const [tick, setTick] = createSignal(0);

  function remember(key: string, entries: PathEntry[], ttlMs: number) {
    if (cache.size >= MAX_CACHE_DIRS && !cache.has(key)) {
      const oldest = cache.keys().next().value;
      if (oldest !== undefined) cache.delete(oldest);
    }
    cache.set(key, { entries, expiresAt: Date.now() + ttlMs });
  }

  function loadDir(resolved: string) {
    if (pending.has(resolved)) return;
    const req = hostFolders(resolved, 0, true)
      .then(page => {
        const entries: PathEntry[] = [
          ...page.entries.map(([, name]) => ({ name, isDir: true })),
          ...(page.files ?? []).map(([, name]) => ({ name, isDir: false })),
        ];
        remember(resolved, entries, HIT_TTL_MS);
      })
      .catch(() => {
        remember(resolved, [], MISS_TTL_MS);
      })
      .finally(() => {
        pending.delete(resolved);
        setTick(n => n + 1);
      });
    pending.set(resolved, req);
  }

  /** Reactive matcher: synchronous on cache hit; triggers a single 1-level lookup on cache miss. */
  function match(text: string): InlineSuggestion | null {
    tick();
    const parsed = parsePathToken(text);
    if (!parsed) return null;
    const resolved = resolveDirPath(baseDir(), parsed.dir);
    if (!resolved) return null;

    const cached = cache.get(resolved);
    if (cached && cached.expiresAt > Date.now()) {
      return matchPathEntries(text, parsed, cached.entries);
    }
    loadDir(resolved);
    return cached ? matchPathEntries(text, parsed, cached.entries) : null;
  }

  return { match };
}
