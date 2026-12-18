import { invoke } from "@tauri-apps/api/core";
import { call } from "./host";
import type { Result } from "./bake";
import type { FileData } from "./files";
import { userLang } from "./language";

export type ExportEntry = {
  id: string;
  path: string;
  script: boolean;
  dataset: boolean;
  issues: Result["issues"];
};
export type ExportPlan = { entries: ExportEntry[]; error: string | null };
export const planExport = (data: FileData) =>
  call<ExportPlan>("plan_export", { data, lang: userLang() });
export const exportBundle = (data: FileData) =>
  invoke<string | null>("export_bundle", { data, lang: userLang() });
