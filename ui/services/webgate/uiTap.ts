import type { Wire } from "../host/keepLink";

type Piece = { path:string; at:number; size:number|null; data:string };
/** A file of the desktop's UI; null when it has none by that name. A link that brings nothing for `wait` is closed. */
export type ReadFile = (path:string, wait?:number) => Promise<Uint8Array<ArrayBuffer>|null>;

/** Within the host's wait for the next one (ASSET_WAIT, web_host). */
const PIECE_MS = 30_000;

/**
 * Reads the desktop's UI over a link that the UI itself also uses (`asset`, web_host's server.rs).
 * `wire` carries everything else, kept until the UI listens. `named` hears which version the desktop is,
 * from the first message.
 */
export function tapUi(raw:Wire, named:(version:unknown)=>void) {
  const pieces = new Map<string, { timer:number; renew:()=>void; resolve:(piece:Piece)=>void; reject:(why:unknown)=>void }>();
  const unheard: string[] = [];
  let hear: ((text:string)=>void)|null = null;
  let begun = false;

  const wire: Wire = {
    send: text => raw.send(text),
    close: code => raw.close(code),
    get onmessage() { return hear ?? (() => {}); },
    set onmessage(next) { hear = next; for (const text of unheard.splice(0)) next(text); },
    onclose: () => {},
  };
  const link = { wire, open:true, read };

  raw.onmessage = text => {
    if (!begun) {
      begun = true;
      named(JSON.parse(text).version);
    } else if (pieces.size && text.includes('"t":"asset"')) {
      const message = JSON.parse(text);
      if (message.t === "asset") {
        const key = `${message.path}@${message.at}`, asked = pieces.get(key);
        pieces.delete(key);
        clearTimeout(asked?.timer);
        asked?.resolve(message);
        return;
      }
    }
    // What is ahead of the answer shows that the link is alive.
    for (const asked of pieces.values()) asked.renew();
    if (hear) hear(text); else unheard.push(text);
  };
  raw.onclose = code => {
    link.open = false;
    for (const { timer, reject } of pieces.values()) { clearTimeout(timer); reject("OFFLINE"); }
    pieces.clear();
    wire.onclose(code);
  };

  const piece = (path:string, at:number, wait:number) => new Promise<Piece>((resolve, reject) => {
    if (!link.open) return reject("OFFLINE");
    const limit = () => window.setTimeout(() => raw.close(1006), wait);
    const asked = { timer:limit(), renew() { clearTimeout(asked.timer); asked.timer = limit(); }, resolve, reject };
    pieces.set(`${path}@${at}`, asked);
    raw.send(JSON.stringify({ t:"asset", path, at }));
  });

  async function read(path:string, wait = PIECE_MS): Promise<Uint8Array<ArrayBuffer>|null> {
    const parts: Uint8Array<ArrayBuffer>[] = [];
    for (let at = 0;;) {
      const { size, data } = await piece(path, at, wait);
      if (size === null) return null;
      const deflated = Uint8Array.from(atob(data), c => c.charCodeAt(0));
      const part = new Uint8Array(await new Response(new Blob([deflated]).stream().pipeThrough(new DecompressionStream("deflate-raw"))).arrayBuffer());
      parts.push(part);
      at += part.length;
      if (at >= size) break;
      if (!part.length) throw "FORMAT";
    }
    return new Uint8Array(await new Blob(parts).arrayBuffer());
  }

  return link;
}
export type TappedLink = ReturnType<typeof tapUi>;
