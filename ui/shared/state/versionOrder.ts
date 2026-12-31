// Which of two versions came later, by Semantic Versioning precedence: 1.0.2 > 1.0.2-rc.* > 1.0.2-beta.* >
// 1.0.2-alpha.*. The one order the UI asks; whether a page and a host are alike asks nothing of it
// (services/host/version.ts), and the app's own releases are ordered by the updater, to the same rules.

const NUMBER = /^\d+$/;

/** One dot-separated part against another: numbers by size and before words, words by ASCII. */
function part(a: string, b: string) {
  const numbers = NUMBER.test(a), byNumber = NUMBER.test(b);
  if (numbers && byNumber) return a.length - b.length || (a < b ? -1 : a > b ? 1 : 0);
  if (numbers !== byNumber) return numbers ? -1 : 1;
  return a < b ? -1 : a > b ? 1 : 0;
}

/** `version` without what follows `+`, which says nothing of the order. */
export const released = (version: string) => version.split("+")[0] ?? "";

/** Below 0 when `a` came before `b`, 0 when neither did (a build and its `tauri dev`). */
export function versionOrder(a: string, b: string) {
  const [coreA = "", ...preA] = released(a).split("-"), [coreB = "", ...preB] = released(b).split("-");
  const numbersA = coreA.split("."), numbersB = coreB.split(".");
  for (let i = 0; i < Math.max(numbersA.length, numbersB.length); i++) {
    const order = part(numbersA[i] ?? "0", numbersB[i] ?? "0");
    if (order) return order;
  }
  // A version with no pre-release comes after every one with one.
  const tagA = preA.join("-"), tagB = preB.join("-");
  if (!tagA || !tagB) return (tagA ? -1 : 0) + (tagB ? 1 : 0);
  const partsA = tagA.split("."), partsB = tagB.split(".");
  for (let i = 0; i < Math.min(partsA.length, partsB.length); i++) {
    const order = part(partsA[i]!, partsB[i]!);
    if (order) return order;
  }
  return partsA.length - partsB.length;
}

/** The latest of `versions`; null for none. */
export const latestOf = (versions: Iterable<string>) => {
  let latest: string | null = null;
  for (const version of versions) if (latest === null || versionOrder(latest, version) < 0) latest = version;
  return latest;
};
