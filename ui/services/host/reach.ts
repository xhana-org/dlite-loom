import type { Wire } from "./keepLink";

/**
 * How long a desktop that is there may take to answer, and a relay to open. Both are a few round trips,
 * well under a second. The only measure of one that is not there: nothing else tells.
 */
export const ANSWER_MS = 3000;

/** `work`, or a rejection with `why` when it takes longer than `ms`. */
export function within<T>(ms:number, work:Promise<T>, why:string) {
  let timer: ReturnType<typeof setTimeout>;
  return Promise.race([work, new Promise<never>((_, reject) => { timer = setTimeout(reject, ms, why); })]).finally(() => clearTimeout(timer));
}

/** A WebSocket to the page's own host. */
export function openSocket(): Promise<Wire> {
  return new Promise((resolve, reject) => {
    const ws = new WebSocket(`${location.protocol === "https:" ? "wss" : "ws"}://${location.host}/ws`);
    const wire: Wire = { send: text => ws.send(text), close: () => ws.close(), onmessage: () => {}, onclose: () => {} };
    ws.onopen = () => resolve(wire);
    ws.onmessage = event => wire.onmessage(String(event.data));
    ws.onclose = event => { reject(event.code); wire.onclose(event.code); };
  });
}
