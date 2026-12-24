import { call, watchRecord } from "./host";

/** The commands entered in the terminal tabs, oldest first, each once. */
export const loadCommands = () => call<[number,string[]]>("command_history");
/** Saves the list over `revision`; the backend tidies it and answers the new revision. */
export const saveCommands = (commands:readonly string[], revision:number) => call<number>("save_command_history",{commands,revision});
/** Calls `changed` on every connection and whenever the list changes. */
export const watchCommands = (changed:()=>void) => watchRecord("command-history-changed",changed);
