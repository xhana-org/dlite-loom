// Which of two versions came later. Only for what to update: whether a page and a host are alike asks
// nothing of the order (services/host/version.ts).
const order = new Intl.Collator("en", { numeric: true });
/** What follows `+` says nothing of the order. 0.9.1-alpha leads up to 0.9.1, so the bare version stands after every word. */
function ranked(version: string) {
  const [name = ""] = version.split("+");
  return name.includes("-") ? name : name + "-z";
}

/** Below 0 when `a` came before `b`, 0 when neither did (a build and its `tauri dev`). */
export const versionOrder = (a: string, b: string) => order.compare(ranked(a), ranked(b));
