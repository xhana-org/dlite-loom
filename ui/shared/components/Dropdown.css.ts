import { responsive } from "../tokens/responsive";
import { globalStyle, type GlobalStyleRule } from "@vanilla-extract/css";
import { tint } from "../tokens/color";
import { vars } from "../tokens/theme.css";

const { color, font, radius, stroke, motion, shadow, space, size, container } = vars;

const field = "select[data-dropdown]";
const quiet = field + ":is([data-dropdown=quiet],[data-dropdown=inline])";
const touch = responsive.touch;
const desktop = responsive.finePointer;
const customizable =
  "(appearance: base-select) and selector(select::picker(select))";

globalStyle(field, {
  minWidth: 0,
  maxWidth: "100%",
  minHeight: size[8],
  padding: `${space[1.5]} ${space[2.5]}`,
  fontFamily: font.family.ui,
  fontSize: font.size.xs,
  fontWeight: font.weight.medium,
  lineHeight: 1.4,
  color: color.text,
  background: color.raised,
  cursor: "pointer",
  border: `${stroke[1]} solid ${color.border}`,
  borderRadius: radius.xl,
  textOverflow: "ellipsis",
  whiteSpace: "nowrap",
  touchAction: "manipulation",
  transitionProperty: "color, background-color",
  transitionDuration: motion.duration.fast,
  transitionTimingFunction: motion.ease.standard,
  "@media": {
    [touch]: {
      minHeight: size[12],
      fontSize: `max(16px, ${font.size.xs})`,
    },
  },
});
globalStyle(quiet, {
  fieldSizing: "content",
  border: "none",
  background: "transparent",
  color: color.text,
  paddingInline: space[2],
  borderRadius: radius.full,
});
globalStyle(field + "[data-dropdown=inline]", {
  paddingInline: space[1],
  fontSize: "inherit",
  fontWeight: font.weight.semibold,
  "@media": { [desktop]: { minHeight: size[7], paddingBlock: space[0.5] } },
});
globalStyle(field + ":enabled:hover", {
  "@media": { [desktop]: { backgroundColor: color.hover } },
});
globalStyle(field + ":disabled", {
  color: color.textMuted,
  cursor: "default",
  opacity: 1,
});
globalStyle(field + ":focus-visible", {
  outline: `${stroke[2]} solid ${color.textMuted}`,
  outlineOffset: space[0.5],
});
globalStyle(field + " option", { color: color.text, backgroundColor: color.raised });
globalStyle(field + " option:disabled", { color: color.textMuted });

// Keep the system picker on touch devices and webviews without customizable selects.
const appearance = "base-select" as GlobalStyleRule["appearance"];
const enhanced = (selector: string, styles: GlobalStyleRule) =>
  globalStyle(selector, {
    "@supports": { [customizable]: { "@media": { [desktop]: styles } } },
  });
enhanced(field, { appearance, alignItems: "center", gap: space[1.5] });
enhanced(field + "::picker(select)", {
  appearance,
  marginBlock: space[1],
  padding: space[1.5],
  overflowY: "auto",
  minWidth: "max(anchor-size(self-inline), 8.5rem)",
  maxHeight: "min(55dvh, 22em)",
  maxWidth: container.lg,
  color: color.text,
  background: color.surface,
  border: `${stroke[1]} solid ${color.border}`,
  borderRadius: radius.xl,
  boxShadow: shadow.float,
  scrollbarWidth: "thin",
  overscrollBehavior: "contain",
});
enhanced(field + "::picker-icon", {
  content: '""',
  width: space[1.5],
  height: space[1.5],
  flexShrink: 0,
  marginInline: space[1],
  marginBottom: space[0.5],
  borderRight: `${stroke[1]} solid currentColor`,
  borderBottom: `${stroke[1]} solid currentColor`,
  transform: "rotate(45deg)",
  color: color.textMuted,
  transition: `transform ${motion.duration.fast} ${motion.ease.standard}`,
});
enhanced(field + ":open::picker-icon", { transform: "rotate(225deg)" });
enhanced(field + " option", {
  minHeight: size[8],
  padding: `${space[1.5]} ${space[2.5]}`,
  gap: space[3],
  borderRadius: radius.lg,
  fontSize: font.size.xs,
  fontWeight: font.weight.medium,
  color: color.text,
  whiteSpace: "normal",
  overflowWrap: "anywhere",
  backgroundColor: "transparent",
  transition: `background-color ${motion.duration.fast} ${motion.ease.standard}, color ${motion.duration.fast} ${motion.ease.standard}`,
});
enhanced(field + " option:checked", {
  color: color.text,
  fontWeight: font.weight.semibold,
  backgroundColor: color.selected,
});
enhanced(field + " option:enabled:is(:hover,:focus-visible)", {
  backgroundColor: tint(color.text, 5),
});
enhanced(field + " option:checked:enabled:is(:hover,:focus-visible)", {
  backgroundColor: color.selected,
});
enhanced(field + " option::checkmark", {
  order: 1,
  marginInlineStart: "auto",
  color: color.accent,
  fontSize: font.size.xs,
});
