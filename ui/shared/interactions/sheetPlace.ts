/** CSS custom properties set on a floating sheet to position its center on desktop/tablet viewports. */
export const SHEET_CENTER_X = "--sheet-center-x";
export const SHEET_CENTER_Y = "--sheet-center-y";

const DEFAULT_MARGIN = 16;

export interface RectLike {
  left: number;
  top: number;
  width: number;
  height: number;
}

export interface SheetPlacement {
  x: number;
  y: number;
}

/**
 * Computes a clamped center coordinate `(x, y)` for a floating sheet of size `(sheetWidth, sheetHeight)`
 * over `anchor`, keeping at least `margin` px from every edge of the viewport.
 * Falls back to the viewport center when the anchor is missing/collapsed or the sheet fills the axis.
 */
export function computeSheetCenter(
  anchor: RectLike | null | undefined,
  viewport: { width: number; height: number },
  sheet: { width: number; height: number },
  margin = DEFAULT_MARGIN,
): SheetPlacement {
  const hasAnchor = !!anchor && (anchor.width > 0 || anchor.height > 0);
  const rawX = hasAnchor ? anchor!.left + anchor!.width / 2 : viewport.width / 2;
  const rawY = hasAnchor ? anchor!.top + anchor!.height / 2 : viewport.height / 2;

  const clampAxis = (raw: number, size: number, limit: number) => {
    const min = margin + size / 2;
    const max = limit - margin - size / 2;
    if (min >= max) return limit / 2;
    return Math.min(max, Math.max(min, raw));
  };

  return {
    x: clampAxis(rawX, sheet.width, viewport.width),
    y: clampAxis(rawY, sheet.height, viewport.height),
  };
}

/**
 * Centers `element` over `anchor` (if present) and clamps it within the current viewport on both axes.
 * Call after opening (so `offsetWidth`/`offsetHeight` reflect the rendered sheet) and on window resize.
 */
export function placeSheet(element: HTMLElement, anchor?: Element | null, margin = DEFAULT_MARGIN) {
  const rect = anchor?.getBoundingClientRect();
  const sheetRect = element.getBoundingClientRect();
  const { x, y } = computeSheetCenter(
    rect,
    { width: window.innerWidth, height: window.innerHeight },
    { width: sheetRect.width || element.offsetWidth, height: sheetRect.height || element.offsetHeight },
    margin,
  );
  element.style.setProperty(SHEET_CENTER_X, `${Math.round(x)}px`);
  element.style.setProperty(SHEET_CENTER_Y, `${Math.round(y)}px`);
}
