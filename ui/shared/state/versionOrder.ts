// Which of two versions came later, by Semantic Versioning's order. Only for what to update: whether a
// page and a host are alike asks nothing of the order (services/host/version.ts).

const parts = (version:string) => {
  const [name = ""] = version.split("+"), at = name.indexOf("-");
  return at < 0 ? [name.split("."), []] as const : [name.slice(0, at).split("."), name.slice(at + 1).split(".")] as const;
};

/** Numbers by size and before words, words by their letters. */
function order(a:string, b:string) {
  const numbers = [a, b].map(part => /^\d+$/.test(part));
  if (numbers[0] && numbers[1]) return Number(a) - Number(b);
  if (numbers[0] !== numbers[1]) return numbers[0] ? -1 : 1;
  return a < b ? -1 : a > b ? 1 : 0;
}

/** Below 0 when `a` came before `b`, 0 when neither did. */
export function versionOrder(a:string, b:string): number {
  const [mainA, preA] = parts(a), [mainB, preB] = parts(b);
  for (let i = 0; i < 3; i++) {
    const main = order(mainA[i] ?? "0", mainB[i] ?? "0");
    if (main) return main;
  }
  // What leads up to a version comes before it.
  if (!preA.length || !preB.length) return preB.length - preA.length;
  for (let i = 0; i < Math.min(preA.length, preB.length); i++) {
    const pre = order(preA[i]!, preB[i]!);
    if (pre) return pre;
  }
  return preA.length - preB.length;
}
