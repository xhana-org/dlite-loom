import { createSignal } from "solid-js";
import {
  closePlugin,
  onPluginLink,
  onPluginState,
  openPlugin,
  pluginReview,
  runPlugin,
  stopPlugin,
  type CollectorState,
} from "../../../services/plugins";
import { presetPlugins, type PresetPlugin } from "../../../services/bake";
import { closeDialog, openDialog } from "../../../shared/interactions/dialog";
import { buildPluginDialog } from "../../../shared/interactions/dialogs";
import { postNotice } from "../../../shared/interactions/notices";
import { runBuiltinRole } from "../../../shared/state/builtinRole";
import { sessionNotices } from "../notices";
import { createHolds } from "./hostHolds";

// Each plugin some view shows is held open on the host, which runs its collector meanwhile.
// One record for every session tab.

const DIALOG = "plugin";
const SCRIPT_PROBLEMS = ["PLUGIN_RUN", "PLUGIN_FILE", "PLUGIN_CODE_LARGE"];
const [states, setStates] = createSignal<Readonly<Record<string, CollectorState>>>({});
/** How a plugin's collector stands; undefined until the host answered. */
export const collectorOf = (name: string): CollectorState | undefined => states()[name];

/** The plugins agents use, and those of them whose values each session's agent writes. */
const [used, setUsed] = createSignal<readonly PresetPlugin[]>([]);
const readUsed = () => void presetPlugins().then(list => { setUsed(() => list); }, () => {});
export const usedByAgents = (name: string) => used().some(p => p.name === name);
export const reports = (name: string) => used().some(p => p.name === name && p.reports);

/** Collectors seen stopped, not started again by a reconnection. */
const stopped = new Set<string>();
/** Digests of the packages handed to a reviewer in this run of the app. */
const reviewed = new Set<string>();
let listening = false;

function keep(name: string, state: CollectorState | undefined) {
  if (state?.kind === "stopped") stopped.add(name);
  else stopped.delete(name);
  setStates(({ [name]: _, ...rest }) => state ? { ...rest, [name]: state } : rest);
}

const holds = createHolds({
  link: onPluginLink,
  open: name => openPlugin(name, !stopped.has(name)),
  close: closePlugin,
  opened(name, state) {
    keep(name, state);
    readUsed();
    if (state.kind === "review") ask(name, state);
  },
  failed(name, problem) {
    // The view itself says what else is wrong with the package; only this hold hears of its scripts.
    if (!SCRIPT_PROBLEMS.includes(String(problem))) return;
    postNotice(sessionNotices.pluginFailed(problem));
    keep(name, { kind: "stopped", code: null });
  },
  dropped: name => keep(name, undefined),
});

/** The plugin is shown somewhere; the returned function says it no longer is. */
export function showPlugin(name: string) {
  if (!listening) {
    listening = true;
    void onPluginState(({ name, state }) => { if (holds.wanted(name)) keep(name, state); });
  }
  return holds.want(name);
}

function ask(name: string, { digest, runs }: Extract<CollectorState, { kind: "review" }>) {
  const close = () => closeDialog(DIALOG);
  openDialog(DIALOG, () => buildPluginDialog({
    name,
    runs,
    reviewed: reviewed.has(digest),
    review: () => { close(); void review(name, digest); },
    run: () => { close(); void start(name, digest); },
    cancel: close,
  }));
}

/** A reviewer only reports; running stays the user's press of a button. */
async function review(name: string, digest: string) {
  try {
    await runBuiltinRole("builtin.security-review", await pluginReview(name));
    reviewed.add(digest);
  } catch (e) {
    postNotice(sessionNotices.pluginReviewFailed(e));
  }
}

async function start(name: string, approve?: string) {
  try {
    const state = await runPlugin(name, approve);
    if (!holds.wanted(name)) return;
    keep(name, state);
    if (state.kind === "review") ask(name, state);
  } catch (e) {
    postNotice(sessionNotices.pluginFailed(e));
  }
}

/** The tab's button: ends a running collector, starts any other (asking first for what is not approved). */
export function toggleCollector(name: string) {
  if (collectorOf(name)?.kind !== "running") return void start(name);
  void stopPlugin(name).then(state => { if (holds.wanted(name)) keep(name, state); }, e => postNotice(sessionNotices.pluginFailed(e)));
}
