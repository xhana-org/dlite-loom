import type { KeptLink } from "../host/keepLink";

/**
 * What the public site's page (ui/webgate/webgate.ts) offers the UI it opened, and stays for: the link
 * to the desktop, and replacing the UI when the desktop has another. A page a desktop serves itself
 * has none. Webgates and UIs of different versions meet here, so its name and shape never change.
 */
export type PageWebgate = {
  host: string;
  link: KeptLink;
  /** Set by the UI: saves what is being written, then calls `go`. Rejects when it cannot, and the UI stays for now. */
  leave: ((go:()=>void)=>Promise<void>)|null;
};
declare global { var loomWebgate: PageWebgate|undefined; }
