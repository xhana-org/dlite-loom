import { createContext, useContext } from "solid-js";
import type { AgentChat } from "./useAgentChat";

export const AgentContext = createContext<AgentChat>();

export function useAgent(): AgentChat {
  return useContext(AgentContext);
}
