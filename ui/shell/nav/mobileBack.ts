type Watcher = EventTarget & { destroy(): void };

/** Leave the next Back to the browser while the exit hint is visible. */
export function watchMobileBack(consume: () => boolean, hint: (visible: boolean) => void) {
  const Watch = (window as Window & { CloseWatcher?: new () => Watcher }).CloseWatcher;
  let watcher: Watcher | undefined;
  let timer: number | undefined;

  function arm() {
    if (timer !== undefined) {
      window.clearTimeout(timer);
      timer = undefined;
      hint(false);
    }
    if (Watch) {
      watcher = new Watch();
      watcher.addEventListener("close", back, { once: true });
    } else if (!history.state?.loomBack) history.forward();
  }

  function back() {
    if (consume()) return arm();
    hint(true);
    timer = window.setTimeout(arm, 2000);
  }

  function resume(event?: Event) {
    if (event?.type === "keydown" && (event as KeyboardEvent).key === "Escape") return;
    if (timer !== undefined) arm();
  }

  function pop(event: PopStateEvent) {
    if (event.state?.loomBack) resume();
    else back();
  }

  if (Watch) arm();
  else {
    // Reuse one same-URL entry, including across reloads.
    if (!history.state?.loomBack) history.pushState({ ...history.state, loomBack: true }, "");
    window.addEventListener("popstate", pop);
  }
  window.addEventListener("pointerdown", resume, true);
  window.addEventListener("keydown", resume, true);
  return () => {
    watcher?.destroy();
    window.clearTimeout(timer);
    if (timer !== undefined) hint(false);
    window.removeEventListener("popstate", pop);
    window.removeEventListener("pointerdown", resume, true);
    window.removeEventListener("keydown", resume, true);
  };
}
