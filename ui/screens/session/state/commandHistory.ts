import { createSignal } from "solid-js";
import { addCommand, editCommand, loadCommands, removeCommand, watchCommands } from "../../../services/commandHistory";
import { can } from "../../../services/host";

const [commands, setCommands] = createSignal<readonly string[]>([]);
let started = false;
let reads = 0;

async function reload() {
  // A device that may not type is not told what was typed.
  if (!can("manage")) return;
  const read = ++reads;
  try {
    const next = await loadCommands();
    if (read === reads) setCommands(() => next);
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

export const rememberCommand = (command: string) => void addCommand(command).catch(() => {});

/** Shows the change at once; one that was refused reads the list again. */
export function rewriteCommand(from: string, to: string) {
  setCommands(list => list.filter(c => c === from || c !== to).map(c => c === from ? to : c));
  void editCommand(from, to).catch(reload);
}

export function forgetCommand(command: string) {
  setCommands(list => list.filter(c => c !== command));
  void removeCommand(command).catch(reload);
}
