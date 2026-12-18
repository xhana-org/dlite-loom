import type { ModelKey } from "../../services/agents";

/** Asks agent_session how it reads model keys. Keys asked in one tick go out as one request, keys asked
 * while a request is out go in the next one, and a batch that fails is asked again after a wait that
 * doubles up to `maxWait`. `reset` starts a new round: what is pending or out is dropped, and answers
 * from an older round are not taken. */
export function keyReads(fetch: (keys: string[]) => Promise<ModelKey[]>, take: (read: ModelKey[]) => void, firstWait = 1000, maxWait = 30000) {
  let pending = new Set<string>();
  let out = new Set<string>();
  let scheduled = false;
  let round = 0;
  let wait = firstWait;

  function flush() {
    scheduled = false;
    const batch = [...pending];
    pending = new Set();
    if (!batch.length) return;
    batch.forEach(k => out.add(k));
    const at = round;
    fetch(batch).then(read => {
      if (at !== round) return;
      batch.forEach(k => out.delete(k));
      wait = firstWait;
      take(read);
    }, () => {
      if (at !== round) return;
      batch.forEach(k => out.delete(k));
      setTimeout(() => { if (at === round) batch.forEach(ask); }, wait);
      wait = Math.min(wait * 2, maxWait);
    });
  }

  function ask(key: string) {
    if (pending.has(key) || out.has(key)) return;
    pending.add(key);
    if (scheduled) return;
    scheduled = true;
    queueMicrotask(flush);
  }

  function reset() {
    round++;
    pending = new Set();
    out = new Set();
    wait = firstWait;
  }

  return { ask, reset };
}
