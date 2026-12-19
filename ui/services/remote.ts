import { call, listen, type Scope } from "./host";

// Remote access, from the desktop window only (the host refuses these to devices), except
// `thisDevice` and `leave`, which a paired device asks about itself.

export type RemoteStatus = { enabled:boolean; host:string|null; problem:string|null; detail:string|null };
/** Easy Connect: on or off, the site its links open (the user's own, else the build's) and relays connected. */
export type EasyView = { enabled:boolean; site:string|null; custom_site:string|null; relays:number };
/** Where this computer's signing keys rest: the system's key store, or a file only this user may read.
 * null until a key is first used in this run (the host touches no store before that). */
export type KeyProtection = "os" | "file";
export type RemoteView = { status:RemoteStatus; url:string|null; qr:string|null; port:number; easy:EasyView; keys:KeyProtection|null };
/** A one-time Easy Connect link and its QR; it pairs one device and lets devices in until it expires. */
export type EasyLink = { url:string; qr:string; expires_ms:number };
export type RemoteCode = { code:string; expires_ms:number };
export type RemoteRequest = { id:string; name:string; created_ms:number };
/** The way in a device last signed in by: Private Connect (Tailscale) or Easy Connect (peer link). */
export type RemoteWay = "private" | "easy";
export type RemoteDevice = { id:string; name:string; scope:Scope; created_ms:number; last_seen_ms:number; way:RemoteWay|null };

export const remoteStatus = () => call<RemoteView>("remote_status");
/** Asks the exposure tool what it serves now, changing nothing (it can take seconds); "remote-changed" follows. */
export const checkRemote = () => call<RemoteView>("remote_check");
export const enableRemote = () => call<RemoteView>("remote_enable");
export const disableRemote = () => call<RemoteView>("remote_disable");
export const enableEasy = () => call<RemoteView>("remote_easy_enable");
export const disableEasy = () => call<RemoteView>("remote_easy_disable");
export const newEasyLink = () => call<EasyLink>("remote_easy_link");
export const setEasySite = (site:string|null) => call<RemoteView>("remote_easy_site",{site});
export const newPairingCode = () => call<RemoteCode>("remote_code");
export const pairingRequests = () => call<RemoteRequest[]>("remote_requests");
export const approveDevice = (request:string, scope:Scope) => call<RemoteDevice>("remote_approve",{request,scope});
export const denyDevice = (request:string) => call<null>("remote_deny",{request});
export const remoteDevices = () => call<RemoteDevice[]>("remote_devices");
export const revokeDevice = (device:string) => call<null>("remote_revoke",{device});
/** This paired device as the desktop knows it (null when it is no longer paired). */
export const thisDevice = () => call<RemoteDevice|null>("remote_device");
/** Unpairs this device: the desktop ends its connections, and it goes back to pairing. */
export const leave = () => call<null>("remote_leave");
/** Changes what a paired device may do; its open connections sign in again with it. */
export const setDeviceScope = (device:string, scope:Scope) => call<null>("remote_set_scope",{device,scope});
/** Anything about remote access changed (toggle, a claim, an approval, a revoke). */
export const watchRemote = (heard:()=>void) => listen("remote-changed",heard);
