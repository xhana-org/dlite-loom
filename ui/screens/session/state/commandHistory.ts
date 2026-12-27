import { createSignal } from "solid-js";
import { loadCommands, saveCommands, watchCommands } from "../../../services/commandHistory";
import { activeHost } from "../../../services/host";

const [commands, setCommands] = createSignal<readonly string[]>([]);
let started = false;

async function reload() {
  // A device that may not type is not told what was typed.
  if (!activeHost.canNow("manage")) return;
  try {
    const [, saved] = await loadCommands();
    setCommands(() => saved);
  } catch {}
}

/** The history every terminal tab shares, oldest first; read on first use and again whenever it changes. */
export function commandHistory() {
  if (!started) {
    started = true;
    watchCommands(() => void reload());
  }
  return commands();
}

/** One change at a time, each made to the list as it is saved now: another device may have added to it. */
let saving = Promise.resolve();
function change(edit: (list: string[]) => string[]) {
  setCommands(list => edit([...list]));
  saving = saving.then(async () => {
    const [revision, saved] = await loadCommands();
    await saveCommands(edit(saved), revision);
  }).catch(reload);
}

/** Keeps an entered command as the newest; one typed after a space stays out, as in a shell. */
export function rememberCommand(command: string) {
  if (command.trim() && !command.startsWith(" ")) change(list => [...list.filter(c => c !== command.trim()), command.trim()]);
}
export const rewriteCommand = (from: string, to: string) =>
  change(list => list.includes(from) ? list.filter(c => c !== to).map(c => c === from ? to : c) : list);
export const forgetCommand = (command: string) => change(list => list.filter(c => c !== command));
