import { parseJsonc } from "./jsonc";
import { onPluginChange, onPluginLink, pluginData, selectPlugin } from "../../../services/plugins";

let latest = 0;

async function release(ticket: number) {
  if (ticket !== latest) return;
  try {
    await selectPlugin(ticket);
  } catch (e) {
    // A disconnected socket drops its subscription on the host.
    if (e === "BUSY") window.setTimeout(() => void release(ticket), 300);
  }
}

/** One active frame per connection. Coalesce events while the current read is in flight. */
export function subscribePlugin(name: string, file: string, deliver: (value: unknown) => void,
  status: (error?: unknown) => void) {
  let revision: string | undefined;
  let source: number | null = null;
  let serial = 0, retry = 0;
  let linked = false, stopped = false, reading = false, pending = false;
  const current = (ticket: number) => !stopped && linked && ticket === serial && serial === latest;

  async function read(ticket: number, attempt = 0) {
    if (!current(ticket)) return;
    if (reading) { pending = true; return; }
    reading = true;
    clearTimeout(retry);
    try {
      const snapshot = await pluginData(ticket, revision);
      if (!current(ticket)) return;
      if (snapshot) {
        deliver(parseJsonc(snapshot.text));
        revision = snapshot.revision;
      }
      status();
    } catch (e) {
      if (!current(ticket)) return;
      // A producer can briefly truncate or lock its file during a save.
      const incomplete = e instanceof SyntaxError || e === "PLUGIN_FORMAT";
      if (e === "BUSY" || (attempt < 2 && (e === "PLUGIN_READ" || e === "PLUGIN_MISSING" || incomplete))) {
        retry = window.setTimeout(() => void read(ticket, attempt + 1), 250);
      } else status(e instanceof SyntaxError ? "PLUGIN_SYNTAX" : e);
    } finally {
      if (current(ticket)) {
        reading = false;
        if (pending) { pending = false; void read(ticket); }
      }
    }
  }

  async function start(ticket: number) {
    if (!current(ticket)) return;
    try {
      const id = await selectPlugin(ticket, name, file);
      if (!current(ticket) || id === null) return;
      source = id;
      void read(ticket);
    } catch (e) {
      if (!current(ticket)) return;
      if (e === "BUSY") retry = window.setTimeout(() => void start(ticket), 300);
      else status(e);
    }
  }

  const off = onPluginChange(id => {
    if (id === source) void read(serial);
  });
  const unlink = onPluginLink(open => {
    if (open === linked) return;
    linked = open;
    source = null;
    reading = pending = false;
    clearTimeout(retry);
    if (open) {
      serial = ++latest;
      void start(serial);
    } else status("OFFLINE");
  });
  return () => {
    stopped = true;
    clearTimeout(retry);
    unlink();
    void off.then(remove => remove());
    if (linked && serial === latest) void release(++latest);
  };
}
