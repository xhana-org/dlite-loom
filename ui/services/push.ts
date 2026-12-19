import { call, listen } from "./host";

// Notifications (Web Push) on this device: the browser's subscription, kept by the host under
// the caller's device. The service worker (public/sw.js) shows what arrives.

export type PushReport = { delivered:number; gone:number; failed:number };
/** Where this page stands: can subscribe, or why not. */
export type PushSupport = "ok"|"unsupported"|"denied";

/** The host's public key, made the first time: asked only to subscribe. */
const pushKey = () => call<string>("push_key");
/** Whether `endpoint` is subscribed for this caller. */
const pushSubscribedAt = (endpoint:string) => call<boolean>("push_subscribed",{endpoint});
/** A test notification: to this device's subscriptions, or from the desktop to every device. */
export const pushTest = () => call<PushReport>("push_test");
/** Quota resets (Unix seconds) the user asked to hear about. Each goes once at its time, even with the
 * automatic ones (`notifications.quotaReset`) off; the host keeps them across restarts. */
export const readResetAlerts = () => call<number[]>("push_resets");
export const askResetAlert = (at_s:number) => call<number[]>("push_schedule_reset",{at_s});
export const forgetResetAlert = (at_s:number) => call<number[]>("push_forget_reset",{at_s});
export const onResetAlertsChanged = (heard:(resets:number[])=>void) => listen<number[]>("push-resets-changed",heard);

export function pushSupport(): PushSupport {
  if (!("serviceWorker" in navigator) || !("PushManager" in window) || !("Notification" in window)) return "unsupported";
  return Notification.permission === "denied" ? "denied" : "ok";
}

/** The service worker that receives pushes, if this page registered one. */
async function worker(): Promise<ServiceWorkerRegistration|null> {
  if (pushSupport() === "unsupported") return null;
  return (await navigator.serviceWorker.getRegistration()) ?? null;
}

/** Whether this device gets notifications from the host now. */
export async function pushSubscribed(): Promise<boolean> {
  const subscription = await (await worker())?.pushManager.getSubscription();
  return subscription ? await pushSubscribedAt(subscription.endpoint) : false;
}

function bytes(base64url:string): Uint8Array<ArrayBuffer> {
  const text = atob(base64url.replaceAll("-","+").replaceAll("_","/"));
  return Uint8Array.from(text, (c) => c.charCodeAt(0));
}

const same = (a:ArrayBuffer|null|undefined, b:Uint8Array) =>
  !!a && a.byteLength === b.length && new Uint8Array(a).every((v,i) => v === b[i]);

/** Turns notifications on for this device. Call it from a tap: browsers ask for permission only then. */
export async function subscribePush(): Promise<void> {
  if (pushSupport() === "unsupported") throw "UNSUPPORTED";
  // Asked first, before anything else is awaited, while the tap still counts as the user's.
  const permission = await Notification.requestPermission();
  if (permission !== "granted") throw permission === "denied" ? "DENIED" : "DISMISSED";
  const registration = await worker();
  if (!registration) throw "UNSUPPORTED";
  const key = bytes(await pushKey());
  let subscription = await registration.pushManager.getSubscription();
  // Made for another computer's key (the same web app, another desktop): replace it.
  if (subscription && !same(subscription.options.applicationServerKey, key)) {
    await subscription.unsubscribe();
    subscription = null;
  }
  subscription ??= await registration.pushManager.subscribe({ userVisibleOnly:true, applicationServerKey:key });
  const keys = subscription.toJSON().keys ?? {};
  await call<void>("push_subscribe",{ endpoint:subscription.endpoint, p256dh:keys.p256dh ?? "", auth:keys.auth ?? "" });
}

/** Turns notifications off for this device. */
export async function unsubscribePush(): Promise<void> {
  const subscription = await (await worker())?.pushManager.getSubscription();
  if (!subscription) return;
  await call<boolean>("push_unsubscribe",{ endpoint:subscription.endpoint });
  await subscription.unsubscribe();
}
