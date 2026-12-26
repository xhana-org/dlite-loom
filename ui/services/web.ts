import { invoke } from "@tauri-apps/api/core";
import { listen } from "@tauri-apps/api/event";

// Web tabs in the desktop window: a native child webview per tab, laid over the preview pane.
// Native only; a remote device opens the page in its own browser.

/** Where a webview goes, in CSS pixels of the window. */
export type WebBounds = { x:number; y:number; width:number; height:number };
/** What a page reported: the address it moved to, or its new title. */
export type WebMoved = { id:string; url:string|null; title:string|null };

/** A web tab as it should stand. `visit` rises each time the tab is sent to `url`; a page moving by itself is no visit. */
export type WebTab = { id:string; url:string; visit:number; bounds:WebBounds; visible:boolean };

/** Everything that should stand in the window now; a tab left out is closed. `page` names this load of the
 * app and `revision` rises with each call: the desktop drops what comes late. */
export const webSync = (page:string, revision:number, tabs:WebTab[]) => invoke<void>("web_sync",{page,revision,tabs});
export const webStep = (id:string, step:"back"|"forward"|"reload") => invoke<void>("web_step",{id,step});
export const onWebMoved = (heard:(moved:WebMoved)=>void) => listen<WebMoved>("web-moved", e => heard(e.payload));
/** The user went into web view `id`. */
export const onWebFocused = (heard:(id:string)=>void) => listen<string>("web-focused", e => heard(e.payload));
