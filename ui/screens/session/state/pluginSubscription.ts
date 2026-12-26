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
  /** Only the acknowledged subscription may read or deliver a snapshot. */
  active?: { busy: boolean; again: boolean };
  recovering: boolean;
  retry: number;
};

const readings = new Map<string, Reading>();
let listening = false;

const keyOf = ({ name, file, session, workspace }: PluginSource) => JSON.stringify([name, file, session, workspace]);
function sourceOf(key: string): PluginSource {
  const [name, file, session, workspace] = JSON.parse(key);
  return { name, file, session, workspace };
}

const follows = createHolds({
  link: onPluginLink,
  open: key => followPlugin(sourceOf(key)),
  close: key => unfollowPlugin(sourceOf(key)),
  opened(key) {
    const reading = readings.get(key);
    if (!reading) return;
    reading.active = { busy: false, again: false };
    void read(key);
  },
  failed(key, problem) {
    const reading = readings.get(key);
    if (!reading) return;
    reading.active = undefined;
    reading.recovering = false;
    tell(reading, problem);
  },
});

function tell(reading: Reading | undefined, problem?: unknown) {
  if (!reading) return;
  clearTimeout(reading.retry);
  reading.problem = problem;
  for (const viewer of reading.viewers) viewer.status(problem);
}

async function read(key: string, attempt = 0) {
  const reading = readings.get(key);
  const active = reading?.active;
  if (!reading || !active) return;
  if (active.busy) { active.again = true; return; }
  active.busy = true;
  clearTimeout(reading.retry);
  const current = () => readings.get(key)?.active === active;
  try {
    const snapshot = await pluginData(sourceOf(key), reading.latest?.revision);
    if (!current()) return;
    reading.recovering = false;
    if (snapshot) {
      const value = parseJsonc(snapshot.text);
      reading.latest = { value, revision: snapshot.revision };
      for (const viewer of reading.viewers) viewer.deliver(value);
    }
    tell(reading);
  } catch (e) {
    if (!current()) return;
    if (e === "PLUGIN_INACTIVE") {
      reading.active = undefined;
      if (reading.recovering) tell(reading, e);
      else {
        reading.recovering = true;
        follows.lost(key);
      }
      return;
    }
    // A producer can briefly truncate or lock its file during a save.
    const incomplete = e instanceof SyntaxError || e === "PLUGIN_FORMAT";
    if (e === "BUSY" || (attempt < 2 && (e === "PLUGIN_READ" || e === "PLUGIN_MISSING" || incomplete))) {
      reading.retry = window.setTimeout(() => void read(key, attempt + 1), 250);
    } else tell(reading, e instanceof SyntaxError ? "PLUGIN_SYNTAX" : e);
  } finally {
    active.busy = false;
    if (active.again && current()) { active.again = false; void read(key); }
  }
}

/** Gives `viewer` the data file's value, now and after each change, until the returned function is called. */
export function subscribePlugin(source: PluginSource, viewer: Viewer) {
  if (!listening) {
    listening = true;
    void onPluginChange(changed => void read(keyOf(changed)));
  }
  const key = keyOf(source);
  const reading: Reading = readings.get(key) ?? { viewers: new Set(), recovering: false, retry: 0 };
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
