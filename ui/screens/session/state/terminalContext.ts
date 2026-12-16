import { createContext, useContext } from "solid-js";
import type { TerminalSession } from "./useTerminalSession";

export const TerminalContext = createContext<TerminalSession>();

export function useTerminal(): TerminalSession {
  return useContext(TerminalContext);
}
