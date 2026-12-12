import { invoke } from "@tauri-apps/api/core";

/** Model key ("provider/model/effort") → recently written "when to use" notes. */
export type UsageHistory = Record<string, string[]>;
export const usageHistory = () => invoke<UsageHistory>("usage_history");
export const saveUsageHistory = (history: UsageHistory) =>
  invoke<void>("save_usage_history", { history });
