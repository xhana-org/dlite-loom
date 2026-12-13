import { call, listen, type Scope } from "./host";

// Remote access, from the desktop window only (the host refuses these to devices).

export type RemoteStatus = { enabled:boolean; host:string|null; problem:string|null; detail:string|null };
export type RemoteView = { status:RemoteStatus; url:string|null; qr:string|null; port:number };
export type RemoteCode = { code:string; expires_ms:number };
export type RemoteRequest = { id:string; name:string; created_ms:number };
export type RemoteDevice = { id:string; name:string; scope:Scope; created_ms:number; last_seen_ms:number };

export const remoteStatus = () => call<RemoteView>("remote_status");
export const enableRemote = () => call<RemoteView>("remote_enable");
export const disableRemote = () => call<RemoteView>("remote_disable");
export const newPairingCode = () => call<RemoteCode>("remote_code");
export const pairingRequests = () => call<RemoteRequest[]>("remote_requests");
export const approveDevice = (request:string, scope:Scope) => call<RemoteDevice>("remote_approve",{request,scope});
export const denyDevice = (request:string) => call<null>("remote_deny",{request});
export const remoteDevices = () => call<RemoteDevice[]>("remote_devices");
export const revokeDevice = (device:string) => call<null>("remote_revoke",{device});
/** Anything about remote access changed (toggle, a claim, an approval, a revoke). */
export const watchRemote = (heard:()=>void) => listen("remote-changed",heard);
