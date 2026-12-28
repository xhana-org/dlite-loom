import { createSignal } from "solid-js";
import { desktop, downloadUpdate, findUpdate, installUpdate, watchUpdateRequest } from "../../services/native";
import { leavePage } from "./pageExit";

// This desktop app's own update: looks for a new version now and then, and puts it in place only when
// the user says so, here or on a device of theirs. Null where this app cannot (a browser, a phone, an app that runs from no package).

const CHECK_MS = 6 * 60 * 60 * 1000;
/** After a look that failed (offline, usually). */
const CHECK_AGAIN_MS = 60 * 60 * 1000;

export interface AppUpdate {
  /** The new version; null while none is known. */
  version: string | null;
  step: "idle" | "checking" | "latest" | "installing";
  /** Why what the user last asked for failed; "" when it did not. */
  failure: string;
}

const [update, setUpdate] = createSignal<AppUpdate | null>(null);
export { update as appUpdate };

const change = (next: Partial<AppUpdate>) => setUpdate(now => now && { ...now, ...next });

/** A look the user asked for says how it ended; one made by itself only ever shows a new version. */
export async function checkAppUpdate() {
  change({ step: "checking", failure: "" });
  try {
    const version = await findUpdate();
    change({ version, step: version ? "idle" : "latest" });
  } catch (code) { change({ step: "idle", failure: String(code) }); }
}

/** Everything open is saved the way quitting saves it; then the app ends and the new version starts. */
async function install(download?: () => Promise<void>) {
  change({ step: "installing", failure: "" });
  try {
    await download?.();
    await leavePage(installUpdate);
  } catch (code) { change({ step: "idle", failure: String(code) }); }
}

export const installAppUpdate = () => install(downloadUpdate);

/** Looks at the start, then on a schedule for as long as the window's page is there. */
export function followAppUpdate() {
  if (!desktop) return;
  let timer: ReturnType<typeof setTimeout>;
  async function look() {
    let next = CHECK_MS;
    const step = update()?.step;
    if (step !== "checking" && step !== "installing") try {
      const version = await findUpdate();
      setUpdate(now => ({ step: "idle", failure: "", ...now, version }));
    } catch (code) {
      if (code === "UNSUPPORTED") return;
      setUpdate(now => now ?? { version: null, step: "idle", failure: "" });
      next = CHECK_AGAIN_MS;
    }
    timer = setTimeout(look, next);
  }
  void look();
  const asked = watchUpdateRequest(() => void install());
  return () => { clearTimeout(timer); void asked.then(stop => stop()); };
}
