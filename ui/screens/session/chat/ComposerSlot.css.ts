import { style } from "@vanilla-extract/css";
import { stateChipHeight } from "./ChatView.css";

/** All the width the session's state leaves; as high as the line it stands in, lowered so its middle is the
 * state chip's middle: a view taller than the chip reaches past it evenly above and below. */
export const slot = style({
  flex: 1,
  minWidth: 0,
  alignSelf: "stretch",
  transform: `translateY(calc(50% - ${stateChipHeight} / 2))`,
});
