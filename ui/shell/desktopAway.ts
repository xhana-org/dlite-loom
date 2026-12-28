import { createEffect, createMemo, createSignal } from "solid-js";
import type { Status } from "../services/host";

/** Brief drops reconnect silently without flashing an overlay. */
const VEIL_MS = 600;

/**
 * What covers the workspace while its desktop is away. `reconnecting`: a disconnect that outlasts the grace
 * window, tries to connect again included. `lost`: one of those tries failed, so the start screen takes the
 * veil's place, with its way to the other desktops, until this one is back. A page's own host never gets
 * there: only a link to another desktop tells a `problem`, and a host that restarts is back by itself.
 */
export function createDesktopAway(entered:() => boolean, status:() => Status) {
  const away = createMemo(() => entered() && (status().link === "offline" || status().link === "connecting"), { name:"desktopAway.away" });
  const lost = createMemo<boolean>(was => away() && (was || status().problem !== null), { name:"desktopAway.lost" });
  const [late, setLate] = createSignal(false);
  createEffect(away, gone => {
    if (!gone) return;
    const timer = window.setTimeout(() => setLate(() => true), VEIL_MS);
    return () => { clearTimeout(timer); setLate(() => false); };
  });
  return { reconnecting:() => late() && !lost(), lost };
}
