/** The user's language as a two-letter code, read from the system. It picks the shipped preset and decides whether publishing waits for English. */
export const userLang = () => (typeof navigator === "undefined" ? "en" : navigator.language || "en").slice(0, 2).toLowerCase();
