/** What a kind of hold on the host is made of. */
export interface HoldKind<T> {
  /** Hears whether the host is reachable: now and on every change. */
  link: (changed: (open: boolean) => void) => unknown;
  open: (key: string) => Promise<T>;
  close: (key: string) => Promise<void>;
  /** The host holds `key`, and it is still wanted. */
  opened: (key: string, value: T) => void;
  /** A wanted `key` is not held: refused, or "OFFLINE" until the connection is back. */
  failed: (key: string, problem: unknown) => void;
  /** Nobody wants `key` any more. */
  dropped?: (key: string) => void;
}

const BUSY_MS = 300;

/** Keeps what the host holds for this connection in line with what the screens want. Any number of
 * screens may want one key: the host is asked at the first and let go after the last, one call at a
 * time for each key. A lost connection drops its holds on the host, so they are made anew. */
export function createHolds<T>(kind: HoldKind<T>) {
  const wanted = new Map<string, number>();
  const held = new Set<string>();
  const settling = new Set<string>();
  let linked = false, listening = false, connection = 0;

  function listen() {
    if (listening) return;
    listening = true;
    kind.link(open => {
      if (open === linked) return;
      linked = open;
      connection++;
      held.clear();
      for (const key of [...wanted.keys()]) {
        if (open) void settle(key);
        else kind.failed(key, "OFFLINE");
      }
    });
  }

  async function settle(key: string) {
    if (settling.has(key)) return;
    settling.add(key);
    try {
      while (linked && held.has(key) !== wanted.has(key)) {
        const opening = wanted.has(key);
        const started = connection;
        try {
          if (opening) {
            held.add(key);
            const value = await kind.open(key);
            if (started === connection && linked && wanted.has(key)) kind.opened(key, value);
          } else {
            held.delete(key);
            await kind.close(key);
          }
        } catch (problem) {
          if (started !== connection) continue;
          if (!linked) return;
          if (problem !== "BUSY") {
            if (opening && wanted.has(key)) kind.failed(key, problem);
            return;
          }
          if (opening) held.delete(key);
          else held.add(key);
          await new Promise(done => setTimeout(done, BUSY_MS));
        }
      }
    } finally {
      settling.delete(key);
    }
  }

  return {
    wanted: (key: string) => wanted.has(key),
    /** The host reported that a previously acquired hold no longer exists. */
    lost(key: string) {
      if (held.delete(key) && wanted.has(key)) void settle(key);
    },
    /** Wants `key` until the returned function is called. */
    want(key: string) {
      listen();
      wanted.set(key, (wanted.get(key) ?? 0) + 1);
      void settle(key);
      let over = false;
      return () => {
        if (over) return;
        over = true;
        const left = wanted.get(key)! - 1;
        if (left) { wanted.set(key, left); return; }
        wanted.delete(key);
        kind.dropped?.(key);
        void settle(key);
      };
    },
  };
}
