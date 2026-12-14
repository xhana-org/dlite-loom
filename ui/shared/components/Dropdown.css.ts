import { responsive } from "../tokens/responsive";
import { globalStyle, type GlobalStyleRule } from "@vanilla-extract/css";
import { vars } from "../tokens/theme.css";

const { color, space, control, font, radius } = vars;

const field = "select[data-dropdown]";
const quiet = field + ":is([data-dropdown=quiet],[data-dropdown=inline])";
const touch = responsive.touch;
const desktop = `${responsive.hover} and (pointer: fine)`;
const customizable =
  "(appearance: base-select) and selector(select::picker(select))";

globalStyle(field, {
  minWidth: 0,
  maxWidth: "100%",
  minHeight: control.target,
  padding: `${space.tight} ${space.inset}`,
  fontFamily: font.family.ui,
  fontSize: font.size.sm,
  fontWeight: 500,
  lineHeight: 1.4,
  color: color.text,
  background: color.raised,
  cursor: "pointer",
  border: `${control.stroke} solid ${control.line}`,
  borderRadius: control.radius,
  textOverflow: "ellipsis",
  whiteSpace: "nowrap",
  touchAction: "manipulation",
  transition: `color ${control.duration}, background-color ${control.duration}`,
  "@media": {
    [touch]: {
      minHeight: control.touchTarget,
      fontSize: `max(1rem, ${font.size.sm})`,
    },
  },
});
globalStyle(quiet, {
  fieldSizing: "content",
  border: "none",
  background: "transparent",
  color: color.text,
  paddingInline: space.sm,
  borderRadius: radius.pill,
});
globalStyle(field + "[data-dropdown=inline]", {
  paddingInline: space.xs,
  fontSize: "inherit",
  fontWeight: 600,
  "@media": { [desktop]: { minHeight: control.compact, paddingBlock: space.hair } },
});
globalStyle(field + ":enabled:hover", {
  "@media": { [desktop]: { backgroundColor: control.hover } },
});
globalStyle(field + ":disabled", {
  color: color.textMuted,
  cursor: "default",
  opacity: 1,
});
globalStyle(field + ":focus-visible", {
  outline: `${control.ring} solid ${color.textMuted}`,
  outlineOffset: space.hair,
});
globalStyle(field + " option", { color: color.text, backgroundColor: color.raised });
globalStyle(field + " option:disabled", { color: color.textMuted });

// Keep the system picker on touch devices and webviews without customizable selects.
const appearance = "base-select" as GlobalStyleRule["appearance"];
const enhanced = (selector: string, styles: GlobalStyleRule) =>
  globalStyle(selector, {
    "@supports": { [customizable]: { "@media": { [desktop]: styles } } },
  });
enhanced(field, { appearance, alignItems: "center", gap: space.tight });
enhanced(field + "::picker(select)", {
  appearance,
  marginBlock: space.xs,
  padding: space.xs,
  overflowY: "auto",
  maxHeight: control.dropdownHeight,
  maxWidth: control.dropdownWidth,
  color: color.text,
  background: color.raised,
  border: `${control.stroke} solid ${control.line}`,
  borderRadius: control.radius,
  boxShadow: control.shadow,
  scrollbarWidth: "thin",
  overscrollBehavior: "contain",
});
enhanced(field + "::picker-icon", {
  content: '""',
  width: space.tight,
  height: space.tight,
  flexShrink: 0,
  marginInline: space.xs,
  marginBottom: space.hair,
  borderRight: `${control.stroke} solid currentColor`,
  borderBottom: `${control.stroke} solid currentColor`,
  transform: "rotate(45deg)",
  color: color.textMuted,
  transition: `transform ${control.duration}`,
});
enhanced(field + ":open::picker-icon", { transform: "rotate(225deg)" });
enhanced(field + " option", {
  minHeight: control.target,
  padding: `${space.tight} ${space.inset}`,
  gap: space.sm,
  borderRadius: radius.md,
  whiteSpace: "normal",
  overflowWrap: "anywhere",
  backgroundColor: "transparent",
});
enhanced(field + " option:checked", {
  color: control.focus,
  backgroundColor: control.active,
});
enhanced(field + " option:enabled:is(:hover,:focus-visible)", {
  backgroundColor: control.hover,
});
enhanced(field + " option::checkmark", {
  order: 1,
  marginInlineStart: "auto",
  color: color.accentCalm,
});
