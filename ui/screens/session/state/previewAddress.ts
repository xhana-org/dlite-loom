import { systemViewByAddress } from "./systemViews.ts";

/** Reserved addresses are interpreted only for user navigation, never for chat links. */
export function previewAddress(input: string) {
  const text = input.trim();
  const system = systemViewByAddress(text);
  if (system) return system;
  const plugin = /^plugin\/([\s\S]*)$/i.exec(text);
  if (plugin) return { kind: "plugin", name: plugin[1]!.trim() } as const;
  return null;
}

/** Built-in address for the session's default file browser app. */
export const DEFAULT_FILES_ADDRESS = "files";
export const isFilesAddress = (input: string) => /^files$/i.test(input.trim());
