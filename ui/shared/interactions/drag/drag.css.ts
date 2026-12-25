import { globalStyle } from "@vanilla-extract/css";
import { vars } from "../../tokens/theme.css";
import { tint } from "../../tokens/color";
import { responsive } from "../../tokens/responsive";

const { color, shadow, space, stroke, motion, zIndex } = vars;

// 끌기 모양 한 벌 — 잡힌 항목은 반투명하게 떠올라 손가락을 따라가고, 이웃은 비켜서고, 다른 받는 자리는 테두리가 선다.
// 자리마다 다른 것(바탕색 등)만 그 자리의 스타일시트가 더한다.

const zone = "[data-drop-zone]";
const reordering = `${zone}[data-reordering]`;

globalStyle(`${reordering} > [data-drag-id]`, {
  transform: "translate3d(var(--shift-x, 0px), var(--shift-y, 0px), 0)",
  transition: `transform ${motion.duration.base} ${motion.ease.out}`,
  "@media": { [responsive.reducedMotion]: { transition: "none" } },
});
globalStyle(`${reordering} > [data-drag-id][data-dragging]`, {
  position: "relative",
  zIndex: zIndex.above,
  opacity: 0.86,
  transform: "translate3d(var(--drag-x, 0px), var(--drag-y, 0px), 0) scale(1.015)",
  transition: "none",
  pointerEvents: "none",
});
/** 묶음으로 끌릴 때 테두리·그림자는 첫 줄만(나머지 줄은 data-dragging="follow"). */
globalStyle(`${reordering} > [data-drag-id][data-dragging=""]`, {
  boxShadow: shadow.float,
  outline: `${stroke[1]} solid ${color.accent}`,
  outlineOffset: space[1],
});
globalStyle(`${reordering}, ${reordering} *`, {
  userSelect: "none",
  WebkitUserSelect: "none",
  WebkitTouchCallout: "none",
  cursor: "grabbing",
});
globalStyle(reordering, { touchAction: "none" });
/** 놓일 곳. 자리는 index.ts가 준다. */
globalStyle("[data-landing]", {
  position: "fixed",
  zIndex: zIndex.drawer,
  pointerEvents: "none",
  border: `${stroke[1]} dashed ${color.textMuted}`,
  background: tint(color.textMuted, 12),
});
/** 목록 밖에서 떠다니는 것(손잡이로 잡은 요소, 항목의 사본). 옮기고 줄이는 값은 index.ts가 준다.
 * 요소가 제 transform을 쓰고 있어도 겹치지 않게 translate·scale을 쓴다. */
globalStyle("[data-afloat][data-afloat]", {
  zIndex: zIndex.banner,
  opacity: 0.86,
  transition: "none",
  pointerEvents: "none",
  boxShadow: shadow.float,
  outline: `${stroke[1]} solid ${color.textMuted}`,
});
globalStyle("[data-carrying], [data-carrying] *", { cursor: "grabbing", userSelect: "none" });
