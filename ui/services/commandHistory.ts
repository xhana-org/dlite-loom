import { call, watchRecord } from "./host";

/** The commands entered in the terminal tabs, oldest first, each once. */
export const loadCommands = () => call<string[]>("command_history");
/** Keeps an entered command as the newest; the backend leaves out what is none (blank, after a space). */
export const addCommand = (command:string) => call<void>("command_history_add",{command});
export const editCommand = (from:string, to:string) => call<void>("command_history_edit",{from,to});
export const removeCommand = (command:string) => call<void>("command_history_remove",{command});
/** Calls `changed` on every connection and whenever the list changes. Returns the unsubscribe. */
export const watchCommands = (changed:()=>void) => watchRecord("command-history-changed",changed);
