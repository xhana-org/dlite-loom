import { createSignal } from "solid-js";
import { closePlugin, onPluginLink, onPluginState, openPlugin, pluginReview, pluginState, runPlugin, stopPlugin, type PluginState } from "../../../services/plugins";
import { presetPlugins } from "../../../services/bake";
import { closeDialog, openDialog } from "../../../shared/interactions/dialog";
import { buildPluginDialog } from "../../../shared/interactions/dialogs";
import { postNotice } from "../../../shared/interactions/notices";
import { runBuiltinRole } from "../../../shared/state/builtinRole";
import { sessionNotices } from "../notices";
import { createHolds } from "./hostHolds";

// How each plugin shown or placed here stands on the host, which runs its scripts. One record for
// every session tab.

const approvalId = (name: string) => `plugin:${name}`;
const [states, setStates] = createSignal<Readonly<Record<string, PluginState>>>({});
/** How a plugin stands; undefined until the host answered. */
export const pluginStateOf = (name: string): PluginState | undefined => states()[name];

/** The plugins with something to say to agents. */
const [used, setUsed] = createSignal<readonly string[]>([]);
let usedRequest = 0;
function readUsed() {
  const request = ++usedRequest;
  void presetPlugins().then(list => {
    if (request === usedRequest) setUsed(() => list.map(p => p.name));
  }, () => {});
}
export const usedByAgents = (name: string) => used().includes(name);

/** The plugins this run of the app handed to a reviewer, those it asked about, and those it has met. */
const reviewed = new Set<string>();
const asked = new Set<string>();
const met = new Set<string>();
let listening = false;

// The run reply and the host broadcast can arrive in either order, even in the same batch.
function keep(name: string, state: PluginState) {
  let approved = false;
  setStates(all => {
    approved = state.known && all[name]?.known === false;
    return { ...all, [name]: state };
  });
  if (approved) {
    closeDialog(approvalId(name));
    readUsed();
  }
}

const holds = createHolds({
  link: onPluginLink,
  open: openPlugin,
  close: closePlugin,
  opened(name, state) {
    readUsed();
    meet(name, state);
  },
  // The view itself says what is wrong with the plugin or the link.
  failed() {},
  dropped: name => { asked.delete(name); },
});

function listen() {
  if (listening) return;
  listening = true;
  void onPluginState(({ name, state }) => keep(name, state));
}

/** A plugin's view is shown somewhere; the returned function says it no longer is. */
export function showPlugin(name: string) {
  listen();
  return holds.want(name);
}

/** These plugins are placed where nothing shows: the user is told of a new one all the same. */
export function meetPlugins(names: readonly string[]) {
  listen();
  for (const name of names) if (!met.has(name)) {
    met.add(name);
    void pluginState(name).then(state => meet(name, state), () => { met.delete(name); });
  }
}

/** Keeps how a plugin stands, and tells the user of one that is new. */
function meet(name: string, state: PluginState) {
  keep(name, state);
  if (!state.known && !asked.has(name)) ask(name, state);
}

function ask(name: string, state: PluginState) {
  asked.add(name);
  const id = approvalId(name);
  const close = () => closeDialog(id);
  let starting = false;
  openDialog(id, () => buildPluginDialog({
    name,
    runs: state.scripts.length > 0,
    reviewed: reviewed.has(name),
    review: () => { close(); void review(name); },
    run: async () => {
      if (starting) return;
      starting = true;
      try { await start(name); } finally { starting = false; }
    },
    cancel: close,
  }));
}

/** A reviewer only reports; running stays the user's press of a button. */
async function review(name: string) {
  try {
    await runBuiltinRole("roles.system_security-review", await pluginReview(name));
    reviewed.add(name);
  } catch (e) {
    postNotice(sessionNotices.pluginReviewFailed(e));
  }
}

async function start(name: string) {
  try {
    const state = await runPlugin(name);
    keep(name, state);
    if (state.scripts.some(s => s.failed)) postNotice(sessionNotices.pluginFailed("PLUGIN_RUN"));
  } catch (e) {
    postNotice(sessionNotices.pluginFailed(e));
  }
}

/** The tab's button: stops what runs, or starts what should (telling first of a new plugin). */
export function togglePlugin(name: string) {
  const state = pluginStateOf(name);
  if (!state?.known) { if (state) ask(name, state); return; }
  if (!state.scripts.some(s => s.running)) return void start(name);
  void stopPlugin(name).then(state => keep(name, state), e => postNotice(sessionNotices.pluginFailed(e)));
}
