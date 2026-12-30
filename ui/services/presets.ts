import { call } from "./host";

/** A preset on the host. `name`: what the user calls it, its own (null: its file cannot be read). `workspaces`: those
 * whose new sessions follow it. */
export type PresetEntry = { key: string; name: string | null; description?: string | null; workspaces: string[] };
/** `default`: the preset of every workspace that names none. `own`: the workspaces that name one. */
export type Presets = { default: string; presets: PresetEntry[]; own: string[] };

export const listPresets = () => call<Presets>("presets");
/** Points a workspace, or with null every one that names none, at preset `key`; null: at none of its own. */
export const applyPreset = (key: string | null, workspace: string | null) => call<void>("apply_preset", { key, workspace });
/** Deletes a user-created preset on the host. */
export const deletePreset = (key: string) => call<number>("delete_preset", { key });
