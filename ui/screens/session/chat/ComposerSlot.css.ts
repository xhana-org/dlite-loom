import { style } from "@vanilla-extract/css";

/** All the width the session's state leaves; as high as the line it stands in. */
export const slot = style({ flex: 1, minWidth: 0, alignSelf: "stretch" });
