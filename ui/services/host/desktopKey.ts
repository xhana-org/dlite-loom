// The desktop app's window keeps what it needs to reach other desktops in the app, never in the webview:
// the keys in the computer's key store, the rest in the app's data (modules/known_desktops). The
// sign-in functions are deviceKey.ts's, `name` being the desktop's id here.

import { invoke } from "@tauri-apps/api/core";
import type { PublicKey } from "./deviceKey";
import type { Target } from "./easyTarget";

type Kept = Target & { device:string|null };

export const list = () => invoke<Kept[]>("desktop_list");
export const add = (t:Target) => invoke<void>("desktop_add", { id:t.host, relays:t.relays, ticket:t.ticket });
export const spend = (host:string, ticket:string) => invoke<void>("desktop_spend", { id:host, ticket });
export const setRuntime = (host:string, runtime:string) => invoke<void>("desktop_set_runtime", { id:host, runtime });
/** The secret key Easy Connect negotiates with, asked for when connecting. */
export const linkKey = (host:string) => invoke<string>("desktop_link_key", { id:host });

export const signedHello = (name:string, challenge:string) => invoke<string|null>("desktop_sign", { id:name, challenge });
export const paired = async (name:string) => (await list()).some(t => t.host === name && t.device !== null);
export const pairingKey = async (name:string): Promise<PublicKey> => ({ kind:"p256", public:await invoke<string>("desktop_public_key", { id:name }) });
export const approved = (name:string, device:string) => invoke<void>("desktop_approved", { id:name, device });
export async function forgetKey(name:string) {
  try { await invoke<void>("desktop_unpaired", { id:name }); } catch { /* the desktop refuses it either way */ }
}
