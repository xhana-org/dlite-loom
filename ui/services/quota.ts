import { call, watchRecord } from "./host";

export type QuotaWindow = { label:string; scope:string|null; used_pct:number; resets_at:number|null; summary:boolean };
/** `account`: an account's key (`claude`, `claude:1`), one of the registry's. */
export type QuotaReport = {
  account:string;
  manual:boolean;
  fetched_at:number|null;
  windows:QuotaWindow[];
  error:"SIGNED_OUT"|"EXPIRED"|"REJECTED"|"FAILED"|null;
};

export const watchQuota = (refresh: () => void) => watchRecord("quota-changed", refresh);
export const quotaSnapshot = () => call<QuotaReport[]>("quota_snapshot");
export const refreshQuota = (account:string) => call<QuotaReport|null>("quota_refresh",{account});
export const refreshAllQuota = () => call<QuotaReport[]>("quota_refresh_all", {}, "extended");
