import type { SourcePreview } from "../../../services/terminal";
import type { previewAddress } from "./previewAddress";

/** What a view shows. A folder at `path` null is the home and drives list; a blank one waits for an
 * address; `none` is a file there is no preview of (`reason`: the read's refusal, as `binary` or
 * `large`, or `reading` until the read is back); `usage` is the app's own usage bar, in the footer alone. */
export type PreviewView =
  | NonNullable<ReturnType<typeof previewAddress>>
  | { kind: "file"; source: SourcePreview }
  | { kind: "folder"; path: string | null }
  | { kind: "none"; path: string; reason: string }
  | { kind: "web"; url: string; title: string }
  | { kind: "usage" }
  | { kind: "blank" };

/** A typed address without its scheme, as a web address: a host name (or localhost, or an IPv4
 * address) with an optional port and path. Null when it does not read as one. A local host goes
 * over http, anything else over https. */
export function webGuess(typed: string): string | null {
  const text = typed.trim();
  const host = /^(localhost|(?:\d{1,3}\.){3}\d{1,3}|(?:[a-z0-9](?:[a-z0-9-]*[a-z0-9])?\.)+[a-z]{2,})(:\d{1,5})?(?:[/?#]\S*)?$/i.exec(text);
  if (!host) return null;
  const local = /^(localhost|127\.|10\.|192\.168\.)/i.test(host[1]!);
  return (local ? "http://" : "https://") + text;
}

/** An address the web view opens. */
export const isWeb = (target: string) => /^https?:\/\/\S+$/i.test(target.trim());

/** The view's address: what its address bar shows and what reopening it would take. */
export const addressOf = (view: PreviewView) =>
  view.kind === "file" ? view.source.path
    : view.kind === "folder" ? view.path ?? ""
    : view.kind === "none" ? view.path
    : view.kind === "web" ? view.url
    : view.kind === "diff" ? "diff"
    : view.kind === "plugin" ? "plugin/" + view.name
    : "";

const nameOf = (path: string) => path.replace(/[\\/]+$/, "").split(/[\\/]/).pop() || path;
const hostOf = (url: string) => { try { return new URL(url).host || url; } catch { return url; } };

export const titleOf = (view: PreviewView) =>
  view.kind === "file" ? nameOf(view.source.path)
    : view.kind === "none" ? nameOf(view.path)
    : view.kind === "web" ? view.title || hostOf(view.url)
    : view.kind === "blank" ? "새 탭"
    : view.kind === "usage" ? "사용량"
    : view.kind === "diff" ? "변경 내역"
    : view.kind === "plugin" ? view.name || "플러그인"
    : view.path ? nameOf(view.path) : "내 PC";
