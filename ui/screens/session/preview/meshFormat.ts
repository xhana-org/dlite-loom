// meshbin v4/v5 파서 — 백엔드 인코더 레이아웃과 1:1. v5는 STEP trim/FBX 형상 선을 싣는다.
// 배열들은 fetch로 받은 ArrayBuffer 위의 뷰라 복사가 없다(모든 필드가 4바이트 정렬).

export interface MeshSubmesh {
  /** rgb = 기본색(sRGB), a = 광택 0~255(재질의 러프니스/스페큘러에서 백엔드가 유도). */
  rgba: [number, number, number, number];
  /** 0(완전 투명)~255(불투명). */
  opacity: number;
  /** 뷰어의 선택·숨김 단위 — 같은 번호의 서브메시는 (같은 인스턴스끼리) 한 오브젝트다. */
  object: number;
  /** xyz 인터리브 위치. */
  positions: Float32Array;
  /** 정점 법선 — null이면 셰이더가 화면 미분으로 플랫 셰이딩. */
  normals: Float32Array | null;
  indices: Uint32Array;
  /** STEP face trim 또는 FBX 형상 경계의 선 쌍. 없으면 삼각형 와이어를 사용한다. */
  wireIndices: Uint32Array | null;
  /** 열 우선 mat4 연속 배열. 같은 geometry를 GPU instance로 배치한다. */
  transforms: Float32Array;
}

export interface MeshData {
  bboxMin: [number, number, number];
  bboxMax: [number, number, number];
  /** 사용자 선호가 없을 때의 기본축. true면 Z-up(STL), false면 Y-up. */
  zUp: boolean;
  submeshes: MeshSubmesh[];
}

const MAGIC = 0x48534d53; // "SMSH"

/** 손상·버전 불일치는 null — 호출부가 아이콘 폴백을 그린다. */
export function parseMeshBin(buf: ArrayBuffer): MeshData | null {
  const view = new DataView(buf);
  const version = buf.byteLength >= 8 ? view.getUint32(4, true) : 0;
  if (buf.byteLength < 40 || view.getUint32(0, true) !== MAGIC || (version !== 4 && version !== 5)) {
    return null;
  }
  const f = (at: number) => view.getFloat32(at, true);
  const bboxMin: [number, number, number] = [f(8), f(12), f(16)];
  const bboxMax: [number, number, number] = [f(20), f(24), f(28)];
  const zUp = view.getUint8(32) === 1;
  const submeshCount = view.getUint32(36, true);
  const headerBytes = version === 5 ? 32 : 28;
  const submeshes: MeshSubmesh[] = [];
  let at = 40;
  for (let i = 0; i < submeshCount; i++) {
    if (at + headerBytes > buf.byteLength) return null;
    const rgba: [number, number, number, number] = [
      view.getUint8(at), view.getUint8(at + 1), view.getUint8(at + 2), view.getUint8(at + 3),
    ];
    const opacity = view.getUint8(at + 4);
    const hasNormals = (view.getUint32(at + 8, true) & 1) !== 0;
    const vertexCount = view.getUint32(at + 12, true);
    const indexCount = view.getUint32(at + 16, true);
    const instanceCount = view.getUint32(at + 20, true);
    const object = view.getUint32(at + 24, true);
    const wireIndexCount = version === 5 ? view.getUint32(at + 28, true) : 0;
    if (instanceCount === 0) return null;
    at += headerBytes;
    const bytes = vertexCount * 12 * (hasNormals ? 2 : 1) + (indexCount + wireIndexCount) * 4 + instanceCount * 64;
    if (at + bytes > buf.byteLength) return null;
    const positions = new Float32Array(buf, at, vertexCount * 3);
    at += vertexCount * 12;
    let normals: Float32Array | null = null;
    if (hasNormals) {
      normals = new Float32Array(buf, at, vertexCount * 3);
      at += vertexCount * 12;
    }
    const indices = new Uint32Array(buf, at, indexCount);
    at += indexCount * 4;
    const wireIndices = version === 5 && wireIndexCount > 0
      ? new Uint32Array(buf, at, wireIndexCount)
      : null;
    at += wireIndexCount * 4;
    const transforms = new Float32Array(buf, at, instanceCount * 16);
    at += instanceCount * 64;
    submeshes.push({ rgba, opacity, object, positions, normals, indices, wireIndices, transforms });
  }
  return at === buf.byteLength ? { bboxMin, bboxMax, zUp, submeshes } : null;
}
