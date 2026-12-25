import { sizes } from "./dockSizes";
import { pinned } from "./views";

// How far the panes above the chat and its composer reach into the stage, as CSS lengths. A short stage
// keeps most of its height for the chat.

export const headerInset = () => pinned("header").length ? `min(${sizes().header}px, 40%)` : "0px";
/** The height of the line above the composer; with nothing pinned there it takes none. */
export const composerInset = () => pinned("composer").length ? `${sizes().composer}px` : "0px";
