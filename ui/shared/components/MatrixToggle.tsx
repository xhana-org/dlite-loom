import { createEffect, onSettled } from "solid-js";
import { shouldReduceMotion } from "../state/settings";
import * as css from "./MatrixToggle.css";

type Particle = {
  sx: number;
  sy: number;
  tx: number;
  ty: number;
  delay: number;
  speed: number;
  size: number;
};

const FLIGHT_MS = 210;
const AFTERGLOW_MS = 140;
const PIXEL_SIZE = 2;

/**
 * Cyberpunk / Matrix-inspired binary switch (`role="switch"`) with pure white active state
 * and horizontal scanline pixel-stream FX matching `ScreenNav`.
 */
export function MatrixToggle(props: {
  label?: string;
  "aria-labelledby"?: string;
  checked: boolean;
  disabled?: boolean;
  toggle: (checked: boolean) => void;
}) {
  let btnEl!: HTMLButtonElement;
  let canvasEl!: HTMLCanvasElement;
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

  createEffect(
    () => ({ checked: props.checked, reduced: shouldReduceMotion() }),
    ({ checked, reduced }, previous) => {
      if (previous === undefined || previous.checked === checked) return;
      stopAnim();
      if (reduced || !btnEl || !canvasEl) return;

      const rect = btnEl.getBoundingClientRect();
      const cw = Math.max(1, Math.ceil(rect.width));
      const ch = Math.max(1, Math.ceil(rect.height));
      const dpr = window.devicePixelRatio || 1;
      canvasEl.width = Math.round(cw * dpr);
      canvasEl.height = Math.round(ch * dpr);
      const ctx = canvasEl.getContext("2d");
      if (!ctx) return;

      const pad = 4;
      const fromX = checked ? pad + 8 : cw - pad - 8;
      const toX = checked ? cw - pad - 8 : pad + 8;
      const particles: Particle[] = [];

      // Horizontal scanline pixel stream across the switch chamber.
      for (let y = 3; y < ch - 3; y += 3) {
        for (let i = 0; i < 3; i++) {
          particles.push({
            sx: fromX + (Math.random() - 0.5) * 10,
            sy: y,
            tx: toX + (Math.random() - 0.5) * 10,
            ty: y,
            delay: Math.random() * 0.28,
            speed: 0.9 + Math.random() * 0.45,
            size: PIXEL_SIZE,
          });
        }
      }

      const ink = getComputedStyle(btnEl).color || "#ffffff";
      const color = checked ? ink : `color-mix(in srgb, ${ink} 72%, transparent)`;
      const start = performance.now();
      let last = start;

      const tick = (now: number) => {
        const elapsed = now - start;
        const dt = Math.min(50, Math.max(0, now - last));
        last = now;
        const progress = Math.min(1, elapsed / FLIGHT_MS);

        ctx.setTransform(dpr, 0, 0, dpr, 0, 0);

        const fadeRate = progress < 1 ? 0.2 : 0.14;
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
            const k = 1 - Math.pow(1 - raw, 3);
            const x = p.sx + (p.tx - p.sx) * k;
            const vel = Math.sin(Math.pow(raw, 0.7) * Math.PI);
            const flicker = 0.72 + 0.28 * Math.sin(elapsed * 0.06 + p.sy);
            ctx.globalAlpha = Math.min(1, vel * 1.4) * flicker;
            ctx.fillRect(Math.round(x), Math.round(p.sy), p.size, p.size);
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
    },
  );

  function flip(next: boolean) {
    if (props.disabled || next === props.checked) return;
    props.toggle(next);
  }

  function onKeyDown(e: KeyboardEvent) {
    if (e.key === "ArrowRight") { e.preventDefault(); flip(true); }
    else if (e.key === "ArrowLeft") { e.preventDefault(); flip(false); }
  }

  return (
    <button
      ref={btnEl}
      type="button"
      role="switch"
      class={css.toggle}
      disabled={props.disabled}
      aria-checked={props.checked ? "true" : "false"}
      aria-label={props["aria-labelledby"] ? undefined : props.label}
      aria-labelledby={props["aria-labelledby"]}
      onClick={() => flip(!props.checked)}
      onKeyDown={onKeyDown}
    >
      <span class={css.matrix} aria-hidden="true" />
      <span class={css.glyph} data-side="on" aria-hidden="true" />
      <span class={css.glyph} data-side="off" aria-hidden="true" />
      <span class={css.core} aria-hidden="true" />
      <canvas ref={canvasEl} class={css.fx} aria-hidden="true" />
    </button>
  );
}
