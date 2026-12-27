import type { KeptPin, Side } from "../../../services/workspaces";

// Declarative registry of built-in system views (native UI modules wired through the shared pin/preview system).
// Add new system views here so address parsing, titles, pin persistence, default pins, and launcher entries stay in one place.

export interface SystemViewSpec {
  readonly kind: string;
  /** Reserved address in the preview address bar (null when not opened by address, e.g. footer-only widget). */
  readonly address: string | null;
  readonly title: string;
  /** Legacy built-in titles migrated automatically in saved bookmarks. */
  readonly aliases?: readonly string[];
  /** Keeps its place and off-override (`on: false`) when hidden from a pin side. */
  readonly persistPinOff: boolean;
  /** Included in the preview home launcher's default built-in items. */
  readonly inLauncher: boolean;
  /** Ensures a default pin exists in `pins.json` until the user moves or hides it. */
  readonly defaultPin?: { readonly side: Side; readonly scope: "all"; readonly on: boolean; readonly weight: number };
}

export const SYSTEM_VIEWS = [
  {
    kind: "diff",
    address: "diff",
    title: "RT Diff",
    aliases: ["변경 내역", "실시간 Diff"],
    persistPinOff: true,
    inLauncher: true,
  },
  {
    kind: "usage",
    address: null,
    title: "사용량",
    persistPinOff: true,
    inLauncher: false,
    defaultPin: { side: "footer", scope: "all", on: true, weight: 1 },
  },
] as const satisfies readonly SystemViewSpec[];

export type SystemViewEntry = (typeof SYSTEM_VIEWS)[number];
export type SystemViewKind = SystemViewEntry["kind"];
export type AddressableSystemViewKind = Extract<SystemViewEntry, { address: string }>["kind"];
export type SystemView = { kind: SystemViewKind };

const byKind = new Map<string, SystemViewSpec>(SYSTEM_VIEWS.map(spec => [spec.kind, spec]));

export const systemViewOf = (kind: string): SystemViewSpec | undefined => byKind.get(kind);

/** Matches a reserved addressable system view (case-insensitive). */
export function systemViewByAddress(input: string): { kind: AddressableSystemViewKind } | null {
  const lower = input.trim().toLowerCase();
  for (const spec of SYSTEM_VIEWS) {
    if (spec.address !== null && spec.address === lower) return { kind: spec.kind as AddressableSystemViewKind };
  }
  return null;
}

/** Whether a bookmark title is still one of the built-in default labels for `spec`. */
export function isDefaultSystemTitle(spec: SystemViewSpec, raw: string): boolean {
  if (!raw || (spec.address !== null && raw.toLowerCase() === spec.address)) return true;
  return spec.aliases?.includes(raw) ?? false;
}

/** Default pins declared by system views (e.g. footer usage). */
export const defaultSystemPins = (): KeptPin[] =>
  SYSTEM_VIEWS.flatMap(spec => "defaultPin" in spec && spec.defaultPin
    ? [{ ...spec.defaultPin, view: { kind: spec.kind } }]
    : []);

