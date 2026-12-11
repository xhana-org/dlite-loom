import { invoke } from "@tauri-apps/api/core";

export type Kind = "Entry" | "Role" | "Agent" | "Shared";
export type Item = {
  id: string;
  kind: "Thinking" | "Script" | "Rule";
  value: string;
};
export type DocumentNode = {
  id: string;
  kind: Kind;
  name: string;
  path: string;
  model: string;
  stack: Item[];
  body?: string;
};
export type Edge = {
  id: string;
  from: string;
  to: string;
  request: string;
  response: string;
};
export type Project = {
  nodes: DocumentNode[];
  edges: Edge[];
  scripts: { id: string; path: string }[];
};
export type Result = {
  text: string;
  issues: { code: string; key: string; line: number; column: number }[];
};
export const templates = () =>
  invoke<Readonly<Record<Kind, string>>>("templates");
export const bake = (project: Project, id: string) =>
  invoke<Result>("bake", { project, id });
