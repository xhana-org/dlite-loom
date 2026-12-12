import { invoke } from "@tauri-apps/api/core";
import type { Project } from "./bake";

export type FileData = {
  project: Project;
  positions: Record<string, { x: number; y: number }>;
  serial: number;
};
export type Target = { token: string; path: string };
export const openProject = () =>
  invoke<(Target & { data: FileData }) | null>("open_project");
export const saveProject = (token: string | null, data: FileData) =>
  invoke<Target | null>("save_project", { token, data });

export type Layout = Pick<FileData, "positions"> & {baseline: FileData["positions"]};
export const loadLayout = (key:string) => invoke<Layout | null>("load_layout",{key});
export const saveLayout = (key:string, layout:Layout | null) => invoke<void>("save_layout",{key,layout});

export const defaultReportDirectory = () => invoke<string>("default_report_directory");
export const pickReportDirectory = () => invoke<string | null>("pick_report_directory");
