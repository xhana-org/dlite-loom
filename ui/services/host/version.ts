// Which UI a page runs, by the version it was built as (writeBundle.ts). Two versions are the same or
// they are not, everywhere: a phone and a desktop ask nothing else about one.

/** The version of the UI in this page: a host puts it on the page it serves, the webgate on its own when it opens a UI. */
export const pageVersion = (): string|null => document.documentElement.dataset.version ?? null;

/** A version is part of an address (services/webgate/uiBundle.ts) and stands on the screen, and another computer says it. */
export const isVersion = (version:unknown): version is string =>
  typeof version === "string" && version.length <= 64 && /^[0-9A-Za-z][0-9A-Za-z.+-]*$/.test(version);
/** What a desktop said its version is; null for anything that is not one. */
export const heardVersion = (said:unknown) => isVersion(said) ? said : null;

/** Whether this page's UI is the one built with a host that says it is `version`. */
export const runsOn = (version:unknown) => version === pageVersion();
