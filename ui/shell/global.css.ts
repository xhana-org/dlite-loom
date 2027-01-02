import { globalStyle } from "@vanilla-extract/css";
import { hiddenBottom, hiddenTop } from "../shared/platform/visibleArea";
import { syntaxKindColors } from "../shared/tokens/syntax";
import { vars } from "../shared/tokens/theme.css";

globalStyle("*, *::before, *::after", { boxSizing: "border-box" });
globalStyle("html", { WebkitTapHighlightColor: "transparent" });
globalStyle('button:focus:not(:focus-visible), [role="button"]:focus:not(:focus-visible)', {
  outline: "none",
});

globalStyle("html, body, #root", {
  margin: 0,
  width: "100%",
  height: "100%",
  overflow: "hidden",
});

// The page does not bounce past its edges (pull-to-refresh, rubber banding).
globalStyle("html, body", { overscrollBehavior: "none" });

globalStyle("body", {
  position: "fixed",
  inset: `${hiddenTop} 0px ${hiddenBottom}`,
  height: "auto",
  background: vars.color.bg,
  color: vars.color.text,
  fontFamily: vars.font.family.ui,
  fontSize: vars.font.size.sm,
});

// Top-layer dialogs and popovers must never inherit pointer-events: none from floating overlay ancestors.
globalStyle("dialog, [popover]", { pointerEvents: "auto" });

// CSS Custom Highlight API syntax colors — paints code tokens with zero extra <span> DOM nodes.
for (const [kind, tone] of Object.entries(syntaxKindColors)) {
  globalStyle(`::highlight(syn-${kind})`, { color: tone });
}
