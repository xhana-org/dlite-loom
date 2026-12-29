import { createMemo, createSignal } from "solid-js";
import {
  compileFileIconRules,
  isDefaultFileIcon,
  matchFileIcon,
  parseFileIconRules,
  serializeFileIconRules,
  type FileIconRuleMap,
} from "../fileIconRules.ts";
import { changeSetting, setting } from "./settings";

export interface FileIconPickerRequest {
  path: string;
  name: string;
  folder: boolean;
  open?: boolean;
  /** Optional preset rule pattern (e.g. `default:folder`, `default:folder-open`, `default:file`). */
  pattern?: string;
}

const [pickerTarget, setPickerTarget] = createSignal<FileIconPickerRequest | null>(null);

export const fileIconPickerTarget = () => pickerTarget();
export const openFileIconPicker = (req: FileIconPickerRequest) => setPickerTarget(() => req);
export const closeFileIconPicker = () => setPickerTarget(() => null);

/** Live parsed user icon rules from `core/policy` (`appearance.fileIcons`). */
export const fileIconRules = createMemo<FileIconRuleMap>(
  () => parseFileIconRules(setting("appearance.fileIcons")),
  { name: "fileIcons.rules" },
);

/** Compiled rule list rebuilt only when `appearance.fileIcons` changes. */
const compiledRules = createMemo(
  () => compileFileIconRules(fileIconRules()),
  { name: "fileIcons.compiled" },
);

/** Resolves the icon id for a file or folder reactively from policy + built-in defaults. */
export function resolveFileIcon(path: string, folder = false, open = false): string {
  return matchFileIcon(path, folder, open, compiledRules());
}

/** True when `path` currently falls back to a default icon (no specific user rule or built-in mapping). */
export function isUsingDefaultIcon(path: string, folder = false): boolean {
  return isDefaultFileIcon(path, folder, compiledRules());
}

/** Adds or updates a single pattern → icon mapping in `core/policy`. */
export function setFileIconRule(pattern: string, icon: string): Promise<void> {
  const key = pattern.trim();
  if (!key || !icon.trim()) return Promise.resolve();
  const next: FileIconRuleMap = { ...fileIconRules(), [key]: icon.trim() };
  return changeSetting("appearance.fileIcons", serializeFileIconRules(next));
}

/** Removes a single pattern override from `core/policy`. */
export function removeFileIconRule(pattern: string): Promise<void> {
  const key = pattern.trim();
  const current = fileIconRules();
  if (!(key in current)) return Promise.resolve();
  const next: FileIconRuleMap = { ...current };
  delete next[key];
  return changeSetting("appearance.fileIcons", serializeFileIconRules(next));
}
