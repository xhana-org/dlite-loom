import { style } from "@vanilla-extract/css";
import { vars as v } from "../../shared/tokens/theme.css";
export const toolbar = style({
  paddingBlock: v.space.xs,
  fontSize: v.font.size.sm,
});
export const changed = style({ color: v.color.gold });
export const error = style({ color: v.color.danger });
