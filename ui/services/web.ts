import { invoke } from "@tauri-apps/api/core";
import { listen } from "@tauri-apps/api/event";

// Web tabs in the desktop window: a native child webview per tab, laid over the preview pane.
// Native only; a browser client frames the page instead.

/** Where a webview goes, in CSS pixels of the window. */
export type WebBounds = { x:number; y:number; width:number; height:number };
/** What a page reported: the address it moved to, or its new title. */
export type WebMoved = { id:string; url:string|null; title:string|null };

export const webOpen = (id:string, url:string, bounds:WebBounds) => invoke<void>("web_open",{id,url,bounds});
export const webBounds = (id:string, bounds:WebBounds) => invoke<void>("web_bounds",{id,bounds});
export const webShow = (id:string, visible:boolean) => invoke<void>("web_show",{id,visible});
export const webStep = (id:string, step:"back"|"forward"|"reload") => invoke<void>("web_step",{id,step});
export const webClose = (id:string) => invoke<void>("web_close",{id});
export const onWebMoved = (heard:(moved:WebMoved)=>void) => listen<WebMoved>("web-moved", e => heard(e.payload));
/** The user went into web view `id`. */
export const onWebFocused = (heard:(id:string)=>void) => listen<string>("web-focused", e => heard(e.payload));
