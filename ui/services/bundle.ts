import { invoke } from "@tauri-apps/api/core";
import type { Result } from "./bake";
import type { FileData } from "./files";

export type ExportEntry = {
  id: string;
  path: string;
  script: boolean;
  dataset: boolean;
  issues: Result["issues"];
};
export type ExportPlan = { entries: ExportEntry[]; error: string | null };
export const planExport = (data: FileData) =>
  invoke<ExportPlan>("plan_export", { data });
export const exportBundle = (data: FileData) =>
  invoke<string | null>("export_bundle", { data });
