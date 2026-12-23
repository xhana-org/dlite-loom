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
import { closeDialog, openDialog } from "../../../shared/interactions/dialog";
import { buildPluginDialog } from "../../../shared/interactions/dialogs";
import { postNotice } from "../../../shared/interactions/notices";
import { runBuiltinRole } from "../../../shared/state/builtinRole";
import { sessionNotices } from "../notices";

// Each plugin some preview tab shows is held open on the host, which runs its collector meanwhile.
// One record for every session tab.

const DIALOG = "plugin";
const [states, setStates] = createSignal<Readonly<Record<string, CollectorState>>>({});
/** How a plugin's collector stands; undefined until the host answered. */
export const collectorOf = (name: string): CollectorState | undefined => states()[name];

/** How many tabs show each plugin. */
const shown = new Map<string, number>();
/** What this connection holds on the host. */
const held = new Set<string>();
const settling = new Set<string>();
/** Collectors seen stopped, not started again by a reconnection. */
const stopped = new Set<string>();
/** Digests of the packages handed to a reviewer in this run of the app. */
const reviewed = new Set<string>();
let linked = false, listening = false;

function keep(name: string, state: CollectorState | undefined) {
  if (state?.kind === "stopped") stopped.add(name);
  else stopped.delete(name);
  setStates(({ [name]: _, ...rest }) => state ? { ...rest, [name]: state } : rest);
}

function listenOnce() {
  if (listening) return;
  listening = true;
  void onPluginState(({ name, state }) => { if (held.has(name)) keep(name, state); });
  onPluginLink(open => {
    if (open === linked) return;
    linked = open;
    held.clear();
    if (open) for (const name of shown.keys()) void settle(name);
  });
}

/** Brings what the host holds in line with the tabs, one call at a time for each plugin. */
async function settle(name: string) {
  if (settling.has(name)) return;
  settling.add(name);
  try {
    while (linked && held.has(name) !== shown.has(name)) {
      try {
        if (shown.has(name)) {
          held.add(name);
          const state = await openPlugin(name, !stopped.has(name));
          if (!shown.has(name)) continue;
          keep(name, state);
          if (state.kind === "review") ask(name, state);
        } else {
          held.delete(name);
          await closePlugin(name);
        }
      } catch (e) {
        if (e !== "BUSY") {
          // The view itself says what is wrong with a package it cannot read.
          if (shown.has(name) && linked && e === "PLUGIN_RUN") postNotice(sessionNotices.pluginFailed(e));
          if (shown.has(name) && linked && e === "PLUGIN_RUN") keep(name, { kind: "stopped", code: null });
          return;
        }
        if (shown.has(name)) held.delete(name);
        else held.add(name);
        await new Promise(done => setTimeout(done, 300));
      }
    }
  } finally {
    settling.delete(name);
  }
}

/** A tab shows the plugin; the returned function says it no longer does. */
export function showPlugin(name: string) {
  listenOnce();
  shown.set(name, (shown.get(name) ?? 0) + 1);
  void settle(name);
  return () => {
    const left = (shown.get(name) ?? 1) - 1;
    if (left) { shown.set(name, left); return; }
    shown.delete(name);
    keep(name, undefined);
    void settle(name);
  };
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
    if (!shown.has(name)) return;
    keep(name, state);
    if (state.kind === "review") ask(name, state);
  } catch (e) {
    postNotice(sessionNotices.pluginFailed(e));
  }
}

/** The tab's button: ends a running collector, starts any other (asking first for what is not approved). */
export function toggleCollector(name: string) {
  if (collectorOf(name)?.kind !== "running") return void start(name);
  void stopPlugin(name).then(state => { if (shown.has(name)) keep(name, state); }, e => postNotice(sessionNotices.pluginFailed(e)));
}
