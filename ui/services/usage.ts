import { call } from "./host";

/** Model key ("provider/model/effort") → recently written "when to use" notes. */
export type UsageHistory = Record<string, string[]>;
export const usageHistory = () => call<UsageHistory>("usage_history");
export const saveUsageHistory = (history: UsageHistory) =>
  call<void>("save_usage_history", { history });
