import { globalStyle } from "@vanilla-extract/css";

// While a finger drags a handle of a selection, the browser moves its end to whatever is under the finger, clipped or
// not, and scrolls it into view. So only the text's own scroller is there to be found: past its edge the finger finds
// the next line in place of a bar or an input over it.
const region = "[data-text-region]";
const selecting = ":root[data-selecting]";
globalStyle(`${selecting}, ${selecting} :not(${region}, ${region} *)`, {
  pointerEvents: "none !important" as "none",
  // Where the finger finds nothing at all, what the selection runs over stays out of it.
  WebkitUserSelect: "none !important" as "none",
  userSelect: "none !important" as "none",
});
globalStyle(`${selecting} ${region}`, { pointerEvents: "auto !important" as "auto" });
globalStyle(`${selecting} ${region} button`, { pointerEvents: "none !important" as "none" });
