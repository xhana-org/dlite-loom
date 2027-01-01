import { call } from "./host";

/** GIT_MISSING · GIT_REFUSED (detail = git's own message) · GIT_FAILED · GIT_NAME, or a storage code. */
export type GitProblem = { code:string; detail:string|null };
export type LayerKey = { kind:"unstaged" } | { kind:"staged" } | { kind:"commit"; oid:string };
export type GitChange = "added"|"modified"|"deleted"|"renamed"|"copied"|"type"|"unmerged"|"untracked";
export type GitFile = { path:string; from:string|null; change:GitChange; added:number|null; removed:number|null; binary:boolean;
  /** Files in it, for a large untracked folder given as one; its `path` ends in `/`. */
  inside:number|null };
export type GitCommit = { parents:string[]; short:string; subject:string; author:string; time:number };
export type GitLayer = { key:LayerKey; commit:GitCommit|null; files:GitFile[]|null };
export type GitCommitPage = { layers:GitLayer[]; more:boolean };
export type GitBranch = { oid:string; name:string; remote:boolean; upstream:string|null; current:boolean };
/** A linked worktree of the repository (a branch seat's folder). */
export type GitWorktree = { folder:string; branch:string|null };
export type GitHead = { branch:string|null; oid:string|null; upstream:string|null; ahead:number; behind:number };
export type GitOverview = {
  root:string;
  head:GitHead;
  branches:GitBranch[];
  /** Linked worktrees, the main one and the shown one left out. */
  worktrees:GitWorktree[];
  base:string|null;
  base_chosen:boolean;
  history_base:string|null;
  base_problem:GitProblem|null;
  /** Top first: working tree, index, then commits newest to oldest down to the base. */
  layers:GitLayer[];
  more_commits:boolean;
  /** Newest commits the upstream has and HEAD does not, as last fetched; `head.behind` counts them all. */
  incoming:GitLayer[];
};
export type GitLine = { kind:"context"|"added"|"removed"|"no-newline"; text:string; old:number|null; new:number|null };
export type GitHunk = { old_start:number; old_lines:number; new_start:number; new_lines:number; section:string; lines:GitLine[] };
export type GitPatch = { hunks:GitHunk[]; truncated:boolean };
export type TimelineEntry = {
  id:number; time:number; path:string; change:GitChange; patch:GitPatch|null; weight:number;
};
type TimelinePage = {
  /** The repository the entries' paths start at. */
  root:string; ready:boolean; gap:boolean; lost:number; initial:number; entries:TimelineEntry[]; after:number; more:boolean;
};
export const gitTimeline = (folder:string, client:string, after:number, close=false) =>
  call<TimelinePage>("git_timeline", {folder, client, after, close});

/** The repository holding `folder` (the shown workspace's folder), else the saved working folder. */
export const gitOverview = (folder:string|null) => call<GitOverview|null>("git_overview",{folder});
export const setGitBase = (root:string, base:string|null) => call<GitOverview>("git_set_base",{root,base});
export const gitFiles = (root:string, layer:LayerKey) => call<GitFile[]>("git_files",{root,layer});
/** The next stretch of what is directly in a folder given as one. */
export const gitFolder = (root:string, path:string, offset:number) =>
  call<{ files:GitFile[]; total:number }>("git_folder",{root,path,offset});
export const gitCommits = (root:string, head:string, base:string|null, offset:number, limit=30) =>
  call<GitCommitPage>("git_commits",{root,head,base,offset,limit});
export const gitPatch = (root:string, layer:LayerKey, file:{path:string; from:string|null; untracked:boolean}) =>
  call<GitPatch>("git_patch",{root,layer,file});
export const switchBranch = (root:string, branch:string) => call<GitOverview>("git_switch",{root,branch});
export const checkoutCommit = (root:string, commit:string) => call<GitOverview>("git_checkout",{root,commit});
/** Stage or unstage files by repository path; no paths means every change. */
export const stageFiles = (root:string, paths:string[]) => call<GitOverview>("git_stage",{root,paths});
export const unstageFiles = (root:string, paths:string[]) => call<GitOverview>("git_unstage",{root,paths});
/** Discards unstaged working-tree changes and untracked files; no paths discards every unstaged change. */
export const discardFiles = (root:string, paths:string[]) => call<GitOverview>("git_discard",{root,paths});
/** Adds an untracked file or folder to the repository's `.gitignore`. */
export const ignorePath = (root:string, path:string) => call<GitOverview>("git_ignore",{root,path});
export const commitStaged = (root:string, message:string) => call<GitOverview>("git_commit",{root,message}, "extended");
/** Updates what is known of the remote; false when not needed. `auto`: nobody asked, so the host decides whether one is due. */
export const gitFetch = (root:string, auto:boolean) => call<boolean>("git_fetch",{root,auto});
/** Removes a linked worktree; git refuses one with changes or untracked files. */
export const removeWorktree = (root:string, folder:string) => call<GitOverview>("git_remove_worktree",{root,folder});
export const createBranch = (root:string, branch:string, start:string) => call<GitOverview>("git_create_branch",{root,branch,start});
