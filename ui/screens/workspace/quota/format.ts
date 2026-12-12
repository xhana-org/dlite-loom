import type { QuotaReport, QuotaWindow } from "../../../services/quota";

export const NAMES = { claude:"Claude", codex:"Codex", antigravity:"Antigravity" } as const;
export const ERRORS = { SIGNED_OUT:"로그인 없음", EXPIRED:"토큰 만료", REJECTED:"거절됨", FAILED:"조회 실패" } as const;
const SPANS: Record<string,string> = { five_hour:"5h", seven_day:"주간" };

export const span = (w:QuotaWindow) => SPANS[w.label] ?? w.label;
const scope = (w:QuotaWindow) => w.scope ? w.scope.charAt(0).toUpperCase()+w.scope.slice(1) : "";
export const windowName = (w:QuotaWindow) => [scope(w),span(w)].filter(Boolean).join(" ");
export const percent = (w:QuotaWindow, used:boolean) => Math.round(used ? w.used_pct : 100-w.used_pct);
export const resetTime = (w:QuotaWindow) => w.resets_at ? new Date(w.resets_at*1000).toLocaleString() : null;
export const level = (w:QuotaWindow) => w.used_pct >= 90 ? "full" : w.used_pct >= 70 ? "warn" : "ok";
/** An agent with no local sign-in is one the user does not run here, so it is left out. */
export const visible = (reports:QuotaReport[]) =>
  reports.filter(r=>r.error!=="SIGNED_OUT" && (r.manual || r.fetched_at!==null));
