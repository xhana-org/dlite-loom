import { call } from "./host";

/** A loom on the host. `name`: what the user calls it, its own (null: its file cannot be read). `workspaces`: those
 * whose new sessions follow it. */
export type LoomEntry = { key: string; name: string | null; workspaces: string[] };
/** `default`: the loom of every workspace that names none. `own`: the workspaces that name one. */
export type Looms = { default: string; looms: LoomEntry[]; own: string[] };

export const listLooms = () => call<Looms>("looms");
/** Points a workspace, or with null every one that names none, at loom `key`; null: at none of its own. */
export const applyLoom = (key: string | null, workspace: string | null) => call<void>("apply_loom", { key, workspace });
