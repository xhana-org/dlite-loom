import { createSignal } from "solid-js";
import type { Host } from "../../services/host";
import { ALIAS_PREFIX } from "../../services/host/easyTarget";
import { desktop } from "../../services/native";

const [aliasRev, setAliasRev] = createSignal(0);

export function readHostAlias(id: string): string {
  aliasRev();
  try { return localStorage.getItem(ALIAS_PREFIX + id)?.trim() ?? ""; }
  catch { return ""; }
}

export function writeHostAlias(id: string, value: string) {
  const next = value.trim();
  try {
    if (next) localStorage.setItem(ALIAS_PREFIX + id, next);
    else localStorage.removeItem(ALIAS_PREFIX + id);
  } catch {}
  setAliasRev(n => n + 1);
}

export function hostFallbackName(host: Host): string {
  return host.hostName() || (host.viaEasy ? host.id.slice(0, 10) : desktop ? "Local" : location.hostname);
}

export function hostLabel(host: Host): string {
  return readHostAlias(host.id) || hostFallbackName(host);
}
