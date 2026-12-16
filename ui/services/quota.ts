import { call } from "./host";

export type QuotaWindow = { label:string; scope:string|null; used_pct:number; resets_at:number|null; summary:boolean };
/** The backend owns the agent list; `agent` is its stable key and `name` its product name. */
export type QuotaReport = {
  agent:string;
  name:string;
  manual:boolean;
  fetched_at:number|null;
  windows:QuotaWindow[];
  error:"SIGNED_OUT"|"EXPIRED"|"REJECTED"|"FAILED"|null;
};

export const quotaSnapshot = () => call<QuotaReport[]>("quota_snapshot");
export const refreshQuota = (agent:string) => call<QuotaReport|null>("quota_refresh",{agent});
export const refreshAllQuota = () => call<QuotaReport[]>("quota_refresh_all");
