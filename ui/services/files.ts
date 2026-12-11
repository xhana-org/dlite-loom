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
