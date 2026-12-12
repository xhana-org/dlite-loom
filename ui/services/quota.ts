import { invoke } from "@tauri-apps/api/core";

export type QuotaWindow = { label:string; scope:string|null; used_pct:number; resets_at:number|null; summary:boolean };
export type QuotaReport = {
  agent:"claude"|"codex"|"antigravity";
  manual:boolean;
  fetched_at:number|null;
  windows:QuotaWindow[];
  error:"SIGNED_OUT"|"EXPIRED"|"REJECTED"|"FAILED"|null;
};

export const quotaSnapshot = () => invoke<QuotaReport[]>("quota_snapshot");
export const refreshQuota = (agent:QuotaReport["agent"]) => invoke<QuotaReport|null>("quota_refresh",{agent});
/** true shows how much is used, false how much is left. */
export const quotaView = () => invoke<boolean>("quota_view");
export const saveQuotaView = (used:boolean) => invoke<void>("save_quota_view",{used});
