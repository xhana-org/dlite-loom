import { createEffect, For, onSettled, Show } from "solid-js";
import { shouldReduceMotion } from "../../shared/state/settings";
import * as css from "./ScreenNav.css";

export type Screen = "session" | "bake" | "git";

export const SCREENS = [
  { id: "session", label: "Session" },
  { id: "git", label: "Git" },
  { id: "bake", label: "Node" },
] as const satisfies readonly { id: Screen; label: string }[];

type Point = { x: number; y: number };
type Particle = {
  sx: number; sy: number;
  tx: number; ty: number;
  delay: number;
  speed: number;
  size: number;
};

const PIXEL_STEP = 2;
const FLIGHT_MS = 340;
const AFTERGLOW_MS = 220;

function sampleTextPixels(
  text: string,
  btn: HTMLButtonElement,
  origin: DOMRect,
  font: string,
): Point[] {
  const rect = btn.getBoundingClientRect();
  const w = Math.max(1, Math.ceil(rect.width) + 8);
  const h = Math.max(1, Math.ceil(rect.height) + 8);
  const off = document.createElement("canvas");
  off.width = w;
  off.height = h;
  const ctx = off.getContext("2d");
  if (!ctx) return [];
  ctx.font = font;
  ctx.fillStyle = "#fff";
  ctx.textAlign = "center";
  ctx.textBaseline = "alphabetic";
  const m = ctx.measureText(text);
  const ascent = m.fontBoundingBoxAscent ?? m.actualBoundingBoxAscent;
  const descent = m.fontBoundingBoxDescent ?? m.actualBoundingBoxDescent;
  ctx.fillText(text, w / 2, h / 2 + (ascent - descent) / 2);
  const data = ctx.getImageData(0, 0, w, h).data;
  const baseX = rect.left - origin.left - 4;
  const baseY = rect.top - origin.top - 4;
  const pts: Point[] = [];
  for (let y = 0; y < h; y += PIXEL_STEP) {
    for (let x = 0; x < w; x += PIXEL_STEP) {
      if (data[(y * w + x) * 4 + 3]! > 90) {
        pts.push({ x: baseX + x, y: baseY + y });
      }
    }
  }
  return pts;
}

/** Group by horizontal scanline (y) and shuffle within each row so pixels stream along flat lanes. */
function sortByHorizontalLanes(pts: Point[]): Point[] {
  const rows = new Map<number, Point[]>();
  for (const p of pts) {
    const key = Math.round(p.y / PIXEL_STEP);
    let row = rows.get(key);
    if (!row) { row = []; rows.set(key, row); }
    row.push(p);
  }
  const out: Point[] = [];
  for (const key of [...rows.keys()].sort((a, b) => a - b)) {
    const row = rows.get(key)!;
    for (let i = row.length - 1; i > 0; i--) {
      const j = Math.floor(Math.random() * (i + 1));
      [row[i], row[j]] = [row[j]!, row[i]!];
    }
    out.push(...row);
  }
  return out;
}

/** Evaluate CSS cubic-bezier(x1, y1, x2, y2) at progress `t` ∈ [0, 1]. */
function cubicBezier(x1: number, y1: number, x2: number, y2: number, t: number): number {
  const cx = 3 * x1, bx = 3 * (x2 - x1) - cx, ax = 1 - cx - bx;
  const cy = 3 * y1, by = 3 * (y2 - y1) - cy, ay = 1 - cy - by;
  let u = t;
  for (let i = 0; i < 4; i++) {
    const x = ((ax * u + bx) * u + cx) * u - t;
    const dx = (3 * ax * u + 2 * bx) * u + cx;
    if (Math.abs(dx) < 1e-6) break;
    u = Math.max(0, Math.min(1, u - x / dx));
  }
  return ((ay * u + by) * u + cy) * u;
}

/** Snappy launch with crisp settle: cubic-bezier(0.16, 1, 0.3, 1). */
const easeSnappy = (t: number) => cubicBezier(0.16, 1, 0.3, 1, t);

export function ScreenNav(props: {
  screen: Screen;
  select: (screen: Screen) => void;
}) {
  let groupEl!: HTMLDivElement;
  let canvasEl!: HTMLCanvasElement;
  const buttons = new Map<Screen, HTMLButtonElement>();
  let raf: number | undefined;

  function stopAnim() {
    if (raf !== undefined) {
      cancelAnimationFrame(raf);
      raf = undefined;
    }
    if (canvasEl) {
      const ctx = canvasEl.getContext("2d");
      ctx?.clearRect(0, 0, canvasEl.width, canvasEl.height);
    }
  }

  onSettled(() => stopAnim);

  const transition = () => ({ screen: props.screen, reduced: shouldReduceMotion() });
  createEffect(transition, ({ screen: next, reduced }, previous) => {
    const from = previous?.screen;
    if (from === undefined || (from === next && !reduced)) return;
    stopAnim();
    if (reduced || !groupEl || !canvasEl) return;
    const fromBtn = buttons.get(from);
    const toBtn = buttons.get(next);
    if (!fromBtn || !toBtn) return;

    const fromItem = SCREENS.find(i => i.id === from);
    const toItem = SCREENS.find(i => i.id === next);
    if (!fromItem || !toItem) return;

    const origin = groupEl.getBoundingClientRect();
    const cs = getComputedStyle(toBtn);
    const font = `700 ${cs.fontSize} ${cs.fontFamily}`;
    // Read from canvas rather than toBtn: toBtn has a 200ms color transition, so without
    // prior :hover (touch/keyboard) its computed color at t=0 is still textMuted.
    const color = getComputedStyle(canvasEl).color;

    const fromPts = sortByHorizontalLanes(sampleTextPixels(fromItem.label, fromBtn, origin, font));
    const toPts = sortByHorizontalLanes(sampleTextPixels(toItem.label, toBtn, origin, font));
    if (!fromPts.length || !toPts.length) return;

    const count = Math.max(fromPts.length, toPts.length);
    const dpr = window.devicePixelRatio || 1;
    const cw = Math.max(1, Math.ceil(origin.width));
    const ch = Math.max(1, Math.ceil(origin.height));
    canvasEl.width = Math.round(cw * dpr);
    canvasEl.height = Math.round(ch * dpr);

    const particles: Particle[] = [];
    for (let i = 0; i < count; i++) {
      const s = fromPts[Math.floor((i * fromPts.length) / count)]!;
      const t = toPts[Math.floor((i * toPts.length) / count)]!;
      particles.push({
        sx: s.x,
        sy: s.y,
        tx: t.x,
        ty: t.y,
        delay: Math.random() * 0.28,
        speed: 0.85 + Math.random() * 0.45,
        size: PIXEL_STEP,
      });
    }

    const ctx = canvasEl.getContext("2d");
    if (!ctx) return;

    const start = performance.now();
    let last = start;
    const tick = (now: number) => {
      const elapsed = now - start;
      const dt = Math.min(50, Math.max(0, now - last));
      last = now;
      const progress = Math.min(1, elapsed / FLIGHT_MS);

      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);

      // Fade previous frame gently so pixel trails burn out like lingering embers.
      // Normalized to frame delta so 60Hz/120Hz/144Hz decay at the same visual rate.
      const fadeRate = progress < 1 ? 0.16 : 0.11;
      const decay = 1 - Math.pow(1 - fadeRate, dt / 16.67);
      ctx.globalCompositeOperation = "destination-out";
      ctx.globalAlpha = decay;
      ctx.fillStyle = "#000";
      ctx.fillRect(0, 0, cw, ch);

      ctx.globalCompositeOperation = "source-over";
      ctx.fillStyle = color;

      if (progress < 1) {
        for (const p of particles) {
          const raw = (progress - p.delay) / ((1 - p.delay) / p.speed);
          if (raw <= 0 || raw >= 1) continue;
          const k = easeSnappy(raw);
          const x = p.sx + (p.tx - p.sx) * k;
          const y = p.sy + (p.ty - p.sy) * k;
          const vel = Math.sin(Math.pow(raw, 0.7) * Math.PI);
          const flicker = 0.75 + 0.25 * Math.sin(elapsed * 0.05 + p.sy);
          ctx.globalAlpha = Math.min(1, vel * 1.45) * flicker;
          ctx.fillRect(Math.round(x), Math.round(y), p.size, p.size);
        }
      }
      ctx.globalAlpha = 1;

      if (elapsed < FLIGHT_MS + AFTERGLOW_MS) {
        raf = requestAnimationFrame(tick);
      } else {
        ctx.clearRect(0, 0, cw, ch);
        raf = undefined;
      }
    };
    raf = requestAnimationFrame(tick);
  });

  return (
    <div ref={groupEl} class={css.group} role="group" aria-label="화면 전환" data-tauri-drag-region>
      <For each={SCREENS}>{(item, idx) => {
        const active = () => props.screen === item.id;
        return <>
          <Show when={idx() > 0}>
            <span class={css.sep} aria-hidden="true" data-tauri-drag-region />
          </Show>
          <button
            ref={el => buttons.set(item.id, el)}
            type="button"
            class={css.tab}
            aria-pressed={active() ? "true" : "false"}
            onClick={() => props.select(item.id)}
          >
            {item.label}
          </button>
        </>;
      }}</For>
      <canvas ref={canvasEl} class={css.fx} aria-hidden="true" />
    </div>
  );
}
