import { call, listen } from "./host";

export type Bookmark = { title: string; address: string; col: number; row: number };
/** Home screen launcher items, grid column count, and optional background image path. */
export type Bookmarks = {
  items: Bookmark[];
  gridCols: number;
  background: string | null;
  initialized: boolean;
};

export const loadBookmarks = () => call<[number, Bookmarks]>("bookmarks");
/** Saves the state over `revision`; the backend tidies it and answers the new revision. */
export const saveBookmarks = (bookmarks: Bookmarks, revision: number) =>
  call<number>("save_bookmarks", { bookmarks, revision });
export const onBookmarksChanged = (changed: () => void) => listen<number>("bookmarks-changed", changed);
