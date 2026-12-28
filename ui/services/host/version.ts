// Which UI a page runs, by the version it was built as (writeBundle.ts). Two versions are the same or
// they are not, everywhere: a phone and a desktop ask nothing else about one.

/** The version of the UI in this page: a host puts it on the page it serves, the webgate on its own when it opens a UI. */
export const pageVersion = (): string|null => document.documentElement.dataset.version || null;

/** Whether this page's UI is the one built with a host that says it is `version`. */
export const runsOn = (version:unknown) => (version || null) === pageVersion();
