// Which of two versions came later. Only for what to update: whether a page and a host are alike asks
// nothing of the order (services/host/version.ts).
const order = new Intl.Collator("en", { numeric: true });
/** 0.9.1-alpha leads up to 0.9.1, so the bare version stands after every word. */
const whole = (version: string) => version.includes("-") ? version : version + "-z";

/** Below 0 when `a` came before `b`, 0 when neither did. */
export const versionOrder = (a: string, b: string) => order.compare(whole(a), whole(b));
