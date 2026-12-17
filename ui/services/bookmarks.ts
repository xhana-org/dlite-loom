import { call, listen } from "./host";

export type Bookmark = { title:string; address:string };
/** Web addresses and local paths, each in the order added. */
export type Bookmarks = { web:Bookmark[]; local:Bookmark[] };

export const loadBookmarks = () => call<[number,Bookmarks]>("bookmarks");
/** Saves the lists over `revision`; the backend tidies them and answers the new revision. */
export const saveBookmarks = (bookmarks:Bookmarks, revision:number) => call<number>("save_bookmarks",{bookmarks,revision});
export const onBookmarksChanged = (changed:()=>void) => listen<number>("bookmarks-changed",changed);
