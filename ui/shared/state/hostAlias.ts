import { createSignal } from "solid-js";
import type { Host } from "../../services/host";
import { nameOf, ownName, saveAlias, savedAlias } from "../../services/host/hostName";

// services/host/hostName.ts for the screens: what they show follows a change.

const [aliasRev, setAliasRev] = createSignal(0);

export function readHostAlias(id: string): string {
  aliasRev();
  return savedAlias(id);
}

export function writeHostAlias(id: string, value: string) {
  saveAlias(id, value);
  setAliasRev(n => n + 1);
}

export function hostFallbackName(host: Host): string {
  return ownName(host.id, host.hostName());
}

export function hostLabel(host: Host): string {
  aliasRev();
  return nameOf(host.id, host.hostName());
}
