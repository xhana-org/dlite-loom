import { createSignal, onSettled } from "solid-js";
import { activeHost, watchRecord } from "../../services/host";
import { loadPins, savePins, type KeptPin } from "../../services/workspaces";
import { postNotice } from "../interactions/notices";
import { shownWorkspace } from "./presets";
import { shown, signOf, turned } from "./pinRules.ts";

// The host's record of pinned views, the one copy every screen reads and changes. The session screen draws it; the skill
// screen reads in it which plugins a role works with.

const [pins, publish] = createSignal<readonly KeptPin[]>([]);
export { pins };
// The same value outside signals, so changes chain without reading back (UI 4-2).
let latest: readonly KeptPin[] = [];
let revision: number | undefined;
let saving = 0;

function set(next: readonly KeptPin[]) {
  latest = next;
  publish(() => next);
}

/** Keeps the record as `next`, here at once and soon on the host. */
export function keepPins(next: readonly KeptPin[]) {
  if (revision === undefined || !activeHost.canNow("manage") || signOf(next) === signOf(latest)) return;
  set(next);
  clearTimeout(saving);
  saving = window.setTimeout(() => {
    saving = 0;
    // Someone else's change came first: theirs shows, and this one is made again on it.
    void savePins(latest, revision!).then(next => { revision = next; }, () => void read());
  }, 200);
}

async function read(version?: number) {
  if (saving || (version !== undefined && version === revision)) return;
  try {
    const [next, kept] = await loadPins();
    if (saving || next === revision) return;
    revision = next;
    set(kept);
  } catch (reason) {
    // Of a lost link the link's own notice tells; the record as last read stays.
    if (reason === "FORMAT") postNotice({ slot: "global", id: "pins", tone: "error", summary: "고정한 화면의 기록(pins.json)을 읽을 수 없어 표시하지 못했습니다. 앱 데이터 폴더에서 이 파일을 지우면 처음 상태로 시작합니다." });
  }
}

/** Follows the host's record, for as long as the current owner lives. */
export const followPins = () => onSettled(() => watchRecord("pins-changed", version => void read(version)));

let homes = new Map<string, string>();
export const homeOf = (session: string) => homes.get(session);
export function keepHomes(workspaces: readonly { id: string; tabs: readonly { id: string }[] }[]) {
  homes = new Map(workspaces.flatMap(w => w.tabs.map(t => [t.id, w.id] as const)));
}

const here = (role: string) => ({ workspace: shownWorkspace()?.id ?? null, session: null, role });
/** The plugins the sessions of `role` in the shown workspace have, and so what their agents read. */
export const pluginsOf = (role: string) => shown(pins(), here(role)).flatMap(({ view }) => view.kind === "plugin" && view.name ? [view.name] : []);
/** Turns a plugin on for those sessions, where it was last, or off. */
export function turnPlugin(role: string, name: string, on: boolean, view: boolean) {
  const at = here(role);
  if (at.workspace !== null) keepPins(turned(latest, name, { scope: { workspace: at.workspace }, role }, on, at, homeOf, view));
}
