import Box from "@lucide/solid/icons/box";
import RotateCcw from "@lucide/solid/icons/rotate-ccw";
import Triangle from "@lucide/solid/icons/triangle";
import { createSignal, onSettled, Show } from "solid-js";
import { orbit, pan, zoom, type Point3 } from "./cameraMotion";
import { parseMeshBin } from "./meshFormat";
import { MeshRenderer, type CameraState, type MeshViewMode, type ModelUpAxis } from "./meshRenderer";
import * as css from "./ModelViewport.css";

function decodeBase64(b64: string): ArrayBuffer {
  const bin = atob(b64);
  const bytes = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i);
  return bytes.buffer;
}

function defaultCamera(center: Point3, radius: number): CameraState {
  return {
    yaw: Math.PI * 0.22,
    pitch: Math.PI * 0.14,
    dist: radius * 2.8,
    target: [center[0], center[1], center[2]],
  };
}

export function ModelViewport(props: { base64: string; onTriangles?: (count: number) => void }) {
  let canvasEl!: HTMLCanvasElement;
  let renderer: MeshRenderer | null = null;
  let cam: CameraState = { yaw: 0, pitch: 0, dist: 2, target: [0, 0, 0] };
  let raf = 0;

  const [error, setError] = createSignal("");
  const [viewMode, setViewMode] = createSignal<MeshViewMode>("solid");
  const [upAxis, setUpAxis] = createSignal<ModelUpAxis>("Y");

  function schedule() {
    if (raf) return;
    raf = requestAnimationFrame(() => {
      raf = 0;
      if (!renderer || !canvasEl) return;
      renderer.resize(canvasEl.clientWidth, canvasEl.clientHeight, window.devicePixelRatio || 1);
      renderer.render(cam);
    });
  }

  function resetView() {
    if (!renderer) return;
    cam = defaultCamera(renderer.center, renderer.radius);
    schedule();
  }

  function toggleWire() {
    if (!renderer) return;
    const next: MeshViewMode = viewMode() === "solid" ? "wireframe" : "solid";
    if (renderer.setViewMode(next)) {
      setViewMode(() => next);
      schedule();
    }
  }

  function cycleAxis() {
    if (!renderer) return;
    const next: ModelUpAxis = upAxis() === "Y" ? "Z" : upAxis() === "Z" ? "X" : "Y";
    renderer.setUpAxis(next);
    setUpAxis(() => next);
    cam = defaultCamera(renderer.center, renderer.radius);
    schedule();
  }

  onSettled(() => {
    try {
      const mesh = parseMeshBin(decodeBase64(props.base64));
      if (!mesh) {
        setError(() => "3D 메시 데이터를 해석할 수 없습니다.");
        return;
      }
      renderer = new MeshRenderer(canvasEl);
      const initialAxis: ModelUpAxis = mesh.zUp ? "Z" : "Y";
      setUpAxis(() => initialAxis);
      renderer.setMesh(mesh, initialAxis);
      props.onTriangles?.(Math.round(renderer.triangleCount));
      cam = defaultCamera(renderer.center, renderer.radius);
      schedule();
    } catch {
      setError(() => "WebGL2 3D 뷰어를 초기화하지 못했습니다.");
      return;
    }

    const ro = new ResizeObserver(() => schedule());
    ro.observe(canvasEl);

    // Mouse orbit / pan / wheel zoom
    let dragging = false;
    let panning = false;
    let lastX = 0;
    let lastY = 0;
    let panPivot: Point3 | null = null;

    const onPointerDown = (e: PointerEvent) => {
      if (e.pointerType === "touch") return;
      if (e.button === 2) return;
      canvasEl.setPointerCapture(e.pointerId);
      dragging = true;
      panning = e.button === 1 || e.shiftKey || e.ctrlKey;
      lastX = e.clientX;
      lastY = e.clientY;
      panPivot = panning && renderer ? (renderer.probe(e.clientX, e.clientY, cam)?.point ?? null) : null;
    };

    const onPointerMove = (e: PointerEvent) => {
      if (e.pointerType === "touch" || !dragging || !renderer) return;
      const dx = e.clientX - lastX;
      const dy = e.clientY - lastY;
      lastX = e.clientX;
      lastY = e.clientY;
      if (panning) {
        pan(cam, dx, dy, canvasEl.clientHeight, panPivot);
      } else {
        orbit(cam, -dx * 0.008, dy * 0.008);
      }
      schedule();
    };

    const onPointerUp = (e: PointerEvent) => {
      if (e.pointerType === "touch") return;
      dragging = false;
      panPivot = null;
      if (canvasEl.hasPointerCapture(e.pointerId)) canvasEl.releasePointerCapture(e.pointerId);
    };

    const onWheel = (e: WheelEvent) => {
      if (!renderer) return;
      e.preventDefault();
      const factor = Math.exp(e.deltaY * 0.0012);
      const pivot = renderer.probe(e.clientX, e.clientY, cam)?.point ?? cam.target;
      zoom(cam, factor, pivot, renderer.radius * 0.15, renderer.radius * 24);
      schedule();
    };

    // Touch orbit (1 finger) + pinch zoom & pan (2 fingers)
    let touchLastX = 0;
    let touchLastY = 0;
    let pinchDist = 0;

    const touchMid = (t0: Touch, t1: Touch) => ({
      x: (t0.clientX + t1.clientX) / 2,
      y: (t0.clientY + t1.clientY) / 2,
      d: Math.hypot(t1.clientX - t0.clientX, t1.clientY - t0.clientY),
    });

    const onTouchStart = (e: TouchEvent) => {
      if (e.touches.length === 1) {
        touchLastX = e.touches[0]!.clientX;
        touchLastY = e.touches[0]!.clientY;
        pinchDist = 0;
      } else if (e.touches.length >= 2) {
        const m = touchMid(e.touches[0]!, e.touches[1]!);
        touchLastX = m.x;
        touchLastY = m.y;
        pinchDist = m.d;
      }
    };

    const onTouchMove = (e: TouchEvent) => {
      if (!renderer) return;
      e.preventDefault();
      if (e.touches.length === 1 && pinchDist === 0) {
        const t = e.touches[0]!;
        orbit(cam, -(t.clientX - touchLastX) * 0.009, (t.clientY - touchLastY) * 0.009);
        touchLastX = t.clientX;
        touchLastY = t.clientY;
        schedule();
      } else if (e.touches.length >= 2) {
        const m = touchMid(e.touches[0]!, e.touches[1]!);
        if (pinchDist > 0 && m.d > 0) {
          zoom(cam, pinchDist / m.d, cam.target, renderer.radius * 0.15, renderer.radius * 24);
        }
        pan(cam, m.x - touchLastX, m.y - touchLastY, canvasEl.clientHeight, null);
        touchLastX = m.x;
        touchLastY = m.y;
        pinchDist = m.d;
        schedule();
      }
    };

    const onTouchEnd = (e: TouchEvent) => {
      if (e.touches.length === 1) {
        touchLastX = e.touches[0]!.clientX;
        touchLastY = e.touches[0]!.clientY;
        pinchDist = 0;
      } else {
        pinchDist = 0;
      }
    };

    canvasEl.addEventListener("pointerdown", onPointerDown);
    canvasEl.addEventListener("pointermove", onPointerMove);
    canvasEl.addEventListener("pointerup", onPointerUp);
    canvasEl.addEventListener("pointercancel", onPointerUp);
    canvasEl.addEventListener("wheel", onWheel, { passive: false });
    canvasEl.addEventListener("touchstart", onTouchStart, { passive: true });
    canvasEl.addEventListener("touchmove", onTouchMove, { passive: false });
    canvasEl.addEventListener("touchend", onTouchEnd, { passive: true });

    return () => {
      if (raf) cancelAnimationFrame(raf);
      ro.disconnect();
      canvasEl.removeEventListener("pointerdown", onPointerDown);
      canvasEl.removeEventListener("pointermove", onPointerMove);
      canvasEl.removeEventListener("pointerup", onPointerUp);
      canvasEl.removeEventListener("pointercancel", onPointerUp);
      canvasEl.removeEventListener("wheel", onWheel);
      canvasEl.removeEventListener("touchstart", onTouchStart);
      canvasEl.removeEventListener("touchmove", onTouchMove);
      canvasEl.removeEventListener("touchend", onTouchEnd);
      renderer?.dispose();
      renderer = null;
    };
  });

  return (
    <div class={css.stage}>
      <canvas ref={canvasEl} class={css.canvas} onDblClick={resetView} />
      <Show when={error()}>
        <div class={css.fallback}>{error()}</div>
      </Show>
      <Show when={!error()}>
        <div class={css.toolbar} role="toolbar" aria-label="3D 뷰어 도구">
          <button type="button" class={css.toolButton} aria-pressed={viewMode() === "wireframe" ? "true" : "false"} data-tip="와이어프레임 전환" onClick={toggleWire}>
            <Triangle aria-hidden="true" />{viewMode() === "wireframe" ? "와이어" : "솔리드"}
          </button>
          <button type="button" class={css.toolButton} data-tip="위쪽 축 전환 (Y / Z / X)" onClick={cycleAxis}>
            <Box aria-hidden="true" />{upAxis()}-Up
          </button>
          <button type="button" class={css.toolButton} data-tip="시점 초기화 (더블클릭)" onClick={resetView}>
            <RotateCcw aria-hidden="true" />
          </button>
        </div>
      </Show>
    </div>
  );
}
