import { sizes } from "./dockSizes";
import { pinned } from "./views";

// How far the panes above and below the chat reach into the stage, as CSS lengths. A short stage
// keeps most of its height for the chat.

export const topInset = () => pinned("top").length ? `min(${sizes().top}px, 40%)` : "0px";
export const bottomInset = () => pinned("bottom").length ? `min(${sizes().bottom}px, 40%)` : "0px";
/** The height of the line above the composer; with nothing pinned there it takes none. */
export const composerInset = () => pinned("composer").length ? `${sizes().composer}px` : "0px";
