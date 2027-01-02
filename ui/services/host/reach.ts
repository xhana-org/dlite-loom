import type { Wire } from "./keepLink";

/**
 * How long a desktop that is there may take to answer, and a relay to open. Both are a few round trips,
 * well under a second. The only measure of one that is not there: nothing else tells.
 */
export const ANSWER_MS = 3000;
/** What the waits of a try are multiplied by after `failed` tries: a slow network gets there in a later one. */
export const patience = (failed:number) => Math.min(2 ** failed, 4);

/** `work`, or a rejection with `why` when it takes longer than `ms`. */
export function within<T>(ms:number, work:Promise<T>, why:string) {
  let timer: ReturnType<typeof setTimeout>;
  return Promise.race([work, new Promise<never>((_, reject) => { timer = setTimeout(reject, ms, why); })]).finally(() => clearTimeout(timer));
}

/**
 * A WebSocket to the page's own host. `failed` is how many tries before this one failed in a row. Rejects with
 * `UNREACHED`: a browser does not tell a host that is off from one that will not have the page.
 */
export function openSocket(failed = 0): Promise<Wire> {
  const ws = new WebSocket(`${location.protocol === "https:" ? "wss" : "ws"}://${location.host}/ws`);
  let ended = false;
  const opened = new Promise<Wire>((resolve, reject) => {
    const wire: Wire = { send: text => ws.send(text), close: (code = 1000) => end(code), onmessage: () => {}, onclose: () => {} };
    /** At once: a socket whose other end is gone says so only minutes after it was closed. */
    function end(code:number) {
      if (ended) return;
      ended = true;
      ws.close();
      reject("UNREACHED");
      wire.onclose(code);
    }
    ws.onopen = () => resolve(wire);
    ws.onmessage = event => { if (!ended) wire.onmessage(String(event.data)); };
    ws.onclose = event => end(event.code);
  });
  return within(ANSWER_MS * patience(failed), opened, "UNREACHED").catch(why => { ws.close(); throw why; });
}
