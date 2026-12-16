// 궤도 카메라의 이동 문법 — 회전은 뷰 중심 턴테이블, 줌·패닝은 잡은 점을 화면에 고정한 채
// 움직인다. 순수 함수: CameraState만 바꾸고 렌더러를 모른다. 규약은 meshRenderer와 같다 — 뷰 회전 R = Rx(pitch)·Ry(yaw),
// 점 p의 뷰 좌표 = R·(p − target) − (0, 0, dist).

import type { CameraState } from "./meshRenderer";

export type Point3 = [number, number, number];

const PITCH_LIMIT = Math.PI * 0.49;
/** 렌더러 perspective의 세로 시야각과 같아야 패닝이 1:1로 따라온다. */
const FOV_Y = Math.PI / 4;

/** 회전 드래그 — target(뷰 중심)을 축으로 한 턴테이블, 세계 Y가 위로 고정된다. */
export function orbit(cam: CameraState, dYaw: number, dPitch: number) {
  cam.yaw += dYaw;
  cam.pitch = Math.min(PITCH_LIMIT, Math.max(-PITCH_LIMIT, cam.pitch + dPitch));
}

/** 휠 확대축소. pivot(커서 아래 점)이 화면에서 움직이지 않도록 target을 pivot 쪽으로 당긴다 —
 * 뷰 좌표를 균일 배율하면 투영이 같으므로 target' = pivot + s·(target − pivot), s = dist'/dist. */
export function zoom(cam: CameraState, factor: number, pivot: Point3, minDist: number, maxDist: number) {
  const next = Math.min(maxDist, Math.max(minDist, cam.dist * factor));
  const s = next / cam.dist;
  cam.dist = next;
  cam.target = add(pivot, scale(sub(cam.target, pivot), s));
}

/** 패닝 드래그. 잡은 점의 깊이(없으면 target 깊이)에서 1px이 덮는 거리로 환산해 잡은 점이
 * 커서에 붙어 따라온다. */
export function pan(cam: CameraState, dxPx: number, dyPx: number, viewportHeightPx: number, pivot: Point3 | null) {
  const depth = pivot
    ? cam.dist - toView(sub(pivot, cam.target), cam.yaw, cam.pitch)[2]
    : cam.dist;
  const perPx = (2 * Math.max(depth, 1e-6) * Math.tan(FOV_Y / 2)) / Math.max(1, viewportHeightPx);
  const right = toWorld([1, 0, 0], cam.yaw, cam.pitch);
  const up = toWorld([0, 1, 0], cam.yaw, cam.pitch);
  cam.target = add(cam.target, scale(sub(scale(up, dyPx), scale(right, dxPx)), perPx));
}

/** 세계 벡터 → 뷰 회전(Ry(yaw) 다음 Rx(pitch)). */
function toView(v: Point3, yaw: number, pitch: number): Point3 {
  const cy = Math.cos(yaw), sy = Math.sin(yaw);
  const cp = Math.cos(pitch), sp = Math.sin(pitch);
  const x = cy * v[0] + sy * v[2];
  const z = -sy * v[0] + cy * v[2];
  return [x, cp * v[1] - sp * z, sp * v[1] + cp * z];
}

/** toView의 역(Rx(−pitch) 다음 Ry(−yaw)). */
function toWorld(v: Point3, yaw: number, pitch: number): Point3 {
  const cy = Math.cos(yaw), sy = Math.sin(yaw);
  const cp = Math.cos(pitch), sp = Math.sin(pitch);
  const y = cp * v[1] + sp * v[2];
  const z = -sp * v[1] + cp * v[2];
  return [cy * v[0] - sy * z, y, sy * v[0] + cy * z];
}

function sub(a: Point3, b: Point3): Point3 {
  return [a[0] - b[0], a[1] - b[1], a[2] - b[2]];
}

function add(a: Point3, b: Point3): Point3 {
  return [a[0] + b[0], a[1] + b[1], a[2] + b[2]];
}

function scale(v: Point3, s: number): Point3 {
  return [v[0] * s, v[1] * s, v[2] * s];
}
