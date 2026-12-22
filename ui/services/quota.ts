import { call } from "./host";

export type QuotaWindow = { label:string; scope:string|null; used_pct:number; resets_at:number|null; summary:boolean };
/** The backend owns the account list: `account` is an account's stable key (`claude`, `claude:1`),
 * `agent` its agent's key, `name` the agent's product name and `n` the account's number (0: the agent's own). */
export type QuotaReport = {
  account:string;
  agent:string;
  name:string;
  n:number;
  manual:boolean;
  fetched_at:number|null;
  windows:QuotaWindow[];
  error:"SIGNED_OUT"|"EXPIRED"|"REJECTED"|"FAILED"|null;
};

export const quotaSnapshot = () => call<QuotaReport[]>("quota_snapshot");
export const refreshQuota = (account:string) => call<QuotaReport|null>("quota_refresh",{account});
export const refreshAllQuota = () => call<QuotaReport[]>("quota_refresh_all");
