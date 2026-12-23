import { followPlugin, onPluginChange, onPluginLink, pluginData, unfollowPlugin, type PluginSource } from "../../../services/plugins";
import { createHolds } from "./hostHolds";
import { parseJsonc } from "./jsonc";

// Each data file some frame shows is followed once on the host and read once per change, however
// many frames show it.

type Viewer = {
  deliver: (value: unknown) => void;
  /** What keeps the data from updating; undefined once it does. */
  status: (problem?: unknown) => void;
};
type Reading = {
  viewers: Set<Viewer>;
  /** The last value read, with the host's name for it. */
  latest?: { value: unknown; revision: string };
  problem?: unknown;
  busy: boolean;
  /** It changed during the read under way. */
  again: boolean;
  retry: number;
};

const readings = new Map<string, Reading>();
let listening = false;

// A plugin's name has no slash, so the first one ends it.
const keyOf = ({ name, file }: PluginSource) => name + "/" + file;
function sourceOf(key: string): PluginSource {
  const end = key.indexOf("/");
  return { name: key.slice(0, end), file: key.slice(end + 1) };
}

const follows = createHolds({
  link: onPluginLink,
  open: key => followPlugin(sourceOf(key)),
  close: key => unfollowPlugin(sourceOf(key)),
  opened: key => { void read(key); },
  failed: (key, problem) => tell(readings.get(key), problem),
});

function tell(reading: Reading | undefined, problem?: unknown) {
  if (!reading) return;
  clearTimeout(reading.retry);
  reading.problem = problem;
  for (const viewer of reading.viewers) viewer.status(problem);
}

async function read(key: string, attempt = 0) {
  const reading = readings.get(key);
  if (!reading) return;
  if (reading.busy) { reading.again = true; return; }
  reading.busy = true;
  clearTimeout(reading.retry);
  const current = () => readings.get(key) === reading;
  try {
    const snapshot = await pluginData(sourceOf(key), reading.latest?.revision);
    if (!current()) return;
    if (snapshot) {
      const value = parseJsonc(snapshot.text);
      reading.latest = { value, revision: snapshot.revision };
      for (const viewer of reading.viewers) viewer.deliver(value);
    }
    tell(reading);
  } catch (e) {
    if (!current()) return;
    // A producer can briefly truncate or lock its file during a save.
    const incomplete = e instanceof SyntaxError || e === "PLUGIN_FORMAT";
    if (e === "BUSY" || (attempt < 2 && (e === "PLUGIN_READ" || e === "PLUGIN_MISSING" || incomplete))) {
      reading.retry = window.setTimeout(() => void read(key, attempt + 1), 250);
    } else tell(reading, e instanceof SyntaxError ? "PLUGIN_SYNTAX" : e);
  } finally {
    reading.busy = false;
    if (reading.again) { reading.again = false; void read(key); }
  }
}

/** Gives `viewer` the data file's value, now and after each change, until the returned function is called. */
export function subscribePlugin(source: PluginSource, viewer: Viewer) {
  if (!listening) {
    listening = true;
    void onPluginChange(changed => void read(keyOf(changed)));
  }
  const key = keyOf(source);
  const reading = readings.get(key) ?? { viewers: new Set<Viewer>(), busy: false, again: false, retry: 0 };
  readings.set(key, reading);
  reading.viewers.add(viewer);
  if (reading.latest) viewer.deliver(reading.latest.value);
  if (reading.problem !== undefined) viewer.status(reading.problem);
  const release = follows.want(key);
  return () => {
    reading.viewers.delete(viewer);
    if (!reading.viewers.size) {
      clearTimeout(reading.retry);
      readings.delete(key);
    }
    release();
  };
}
