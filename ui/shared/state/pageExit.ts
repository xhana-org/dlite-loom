/** Each mounted editor owns its save. A rejected save keeps the current page alive. */
const saves = new Set<() => void | Promise<void>>();
let leaving = false;

export function beforePageExit(save:() => void | Promise<void>) {
  saves.add(save);
  return () => { saves.delete(save); };
}

export async function leavePage(leave:() => void | Promise<void>) {
  if (leaving) return;
  leaving = true;
  try {
    const results = await Promise.allSettled([...saves].map(save => Promise.resolve().then(save)));
    const failure = results.find(result => result.status === "rejected");
    if (failure) throw failure.reason;
    await leave();
  } finally {
    leaving = false;
  }
}
