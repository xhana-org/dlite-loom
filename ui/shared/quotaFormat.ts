import type { QuotaReport, QuotaWindow } from "../services/quota";

export const ERRORS = { SIGNED_OUT:"로그인 없음", EXPIRED:"토큰 만료", REJECTED:"거절됨", FAILED:"조회 실패" } as const;
const SPANS: Record<string,string> = { five_hour:"5h", seven_day:"주간" };

export const span = (w:QuotaWindow) => SPANS[w.label] ?? w.label;
const scope = (w:QuotaWindow) => w.scope ? w.scope.charAt(0).toUpperCase()+w.scope.slice(1) : "";
export const windowName = (w:QuotaWindow) => [scope(w),span(w)].filter(Boolean).join(" ");
export const percent = (w:QuotaWindow, used:boolean) => Math.round(used ? w.used_pct : 100-w.used_pct);
export function resetTime(w:QuotaWindow, nowMs = Date.now()): string | null {
  if (!w.resets_at) return null;
  const totalMins = Math.max(0, Math.ceil((w.resets_at * 1000 - nowMs) / 60_000));
  const days = Math.floor(totalMins / (60 * 24));
  const hours = Math.floor((totalMins % (60 * 24)) / 60);
  const mins = totalMins % 60;
  const parts: string[] = [];
  if (days > 0) parts.push(`${days}일`);
  if (hours > 0 || days > 0) parts.push(`${hours}시간`);
  parts.push(`${mins}분`);
  return `${parts.join(" ")} 남음`;
}
export const level = (w:QuotaWindow) => w.used_pct >= 90 ? "full" : w.used_pct >= 70 ? "warn" : "ok";
/** An account as the user reads it: the agent's name, with its number when it is not the agent's own (`Claude:1`). */
export const accountName = (r:Pick<QuotaReport,"name"|"n">) => r.n ? `${r.name}:${r.n}` : r.name;
/** An agent with no local sign-in is one the user does not run here, so it is left out. */
export const visible = (reports:QuotaReport[]) =>
  reports.filter(r=>r.error!=="SIGNED_OUT" && (r.manual || r.fetched_at!==null));

export function sortReports(reports: QuotaReport[], order: readonly string[]): QuotaReport[] {
  if (!order.length) return reports;
  const rank = new Map(order.map((id, i) => [id, i]));
  return [...reports].sort((a, b) =>
    (rank.get(a.account) ?? Number.MAX_SAFE_INTEGER) - (rank.get(b.account) ?? Number.MAX_SAFE_INTEGER),
  );
}

export function moveId(ids: readonly string[], fromId: string, toIndex: number): string[] {
  const fromIndex = ids.indexOf(fromId);
  if (fromIndex < 0 || fromIndex === toIndex || toIndex < 0 || toIndex >= ids.length) return [...ids];
  const next = [...ids];
  const [item] = next.splice(fromIndex, 1);
  next.splice(toIndex, 0, item!);
  return next;
}
