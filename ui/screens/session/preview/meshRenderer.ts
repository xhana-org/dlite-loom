// WebGL2 메시 렌더러 — 외부 의존 없는 최소 구현. 프레임 루프가 없다: 카메라·크기가 바뀔
// 때만 호출부가 render()를 부른다(온디맨드 렌더 — 상호작용 없는 미리보기는 GPU 0%).
// 셰이딩은 헤드라이트 램버트 양면. 법선 없는 서브메시(STL)는 프래그먼트 미분으로 면 법선을
// 계산한다 — 전송·메모리를 줄이면서 하드 엣지가 정확한, 플랫 셰이딩의 최적 경로.

import type { MeshData } from "./meshFormat";
import { MODEL_OBJECT_OUTLINE, MODEL_SELECTED_TRIANGLE, MODEL_WIREFRAME_LINE, MODEL_WIREFRAME_OUTLINE } from "./viewportPalette";

export type ModelUpAxis = "X" | "Y" | "Z";

export interface CameraState {
  /** 궤도 각(라디안) — yaw는 수평, pitch는 수직(±89° 클램프는 호출부). */
  yaw: number;
  pitch: number;
  /** 타깃까지의 거리. */
  dist: number;
  /** 궤도 중심(Y-up 세계 좌표). */
  target: [number, number, number];
}

export type MeshViewMode = "solid" | "wireframe" | "tessellation";

type Point3 = [number, number, number];

/** 선택·숨김의 단위 — meshbin 오브젝트 번호가 같은 서브메시들의 한 인스턴스(STEP은 배치된
 * 부품, FBX·glTF는 노드, OBJ는 그룹, STL은 전체). */
export interface MeshObjectRef {
  object: number;
  instanceIndex: number;
}

/** meshbin이 보존하는 범위 안에서 재현 가능한 삼각형 진단 정보. */
export interface MeshPick {
  submeshIndex: number;
  instanceIndex: number;
  triangleIndex: number;
  vertexIndices: [number, number, number];
  /** 서브메시 자체 좌표. */
  localVertices: [Point3, Point3, Point3];
  /** STEP 인스턴스 변환까지 적용한 원본 모델 좌표(표시용 up-axis 변환 전). */
  modelVertices: [Point3, Point3, Point3];
  modelPoint: Point3;
  edgeLengths: [number, number, number];
  area: number;
  aspectRatio: number;
  /** 정삼각형=1, 퇴화 삼각형=0인 형상 품질. */
  quality: number;
}

const VS = `#version 300 es
layout(location=0) in vec3 a_pos;
layout(location=1) in vec3 a_nrm;
layout(location=2) in mat4 a_instance;
uniform mat4 u_mvp;
uniform mat4 u_mv;
// 인스턴스 구간을 나눠 그리면 gl_InstanceID가 구간마다 0부터라, 구간 시작을 더해 원래 번호를 복원한다.
uniform int u_instanceBase;
out vec3 v_posView;
out vec3 v_nrmView;
flat out int v_instance;
void main() {
  v_instance = u_instanceBase + gl_InstanceID;
  vec4 world = a_instance * vec4(a_pos, 1.0);
  v_posView = (u_mv * world).xyz;
  // STEP instance와 mv가 회전+이동뿐이라 상단 3×3이 곧 법선 행렬이다.
  v_nrmView = mat3(u_mv) * mat3(a_instance) * a_nrm;
  gl_Position = u_mvp * world;
}`;

// 조명: 좌상단 키 라이트(형태의 명암) + 세계 위쪽 반구광(부드러운 채움) + 스페큘러(재질감).
// 헤드라이트 단독은 곡면 대비가 죽어 "실루엣 덩어리"가 되므로 반드시 카메라에서 비껴 든다.
// 셰이딩은 선형 공간에서 하고 마지막에 감마 인코드 — u_color는 JS에서 선형으로 변환해 온다.
const FS = `#version 300 es
precision highp float;
in vec3 v_posView;
in vec3 v_nrmView;
flat in int v_instance;
uniform vec3 u_color;
uniform vec3 u_upView;
uniform float u_gloss;
uniform float u_opacity;
uniform bool u_flatNormals;
uniform int u_mode;
uniform int u_submesh;
// 진단 색(viewportPalette) — 감마 인코드 없이 그대로 나가므로 sRGB 값 자체다.
uniform vec4 u_wireColor;
uniform vec4 u_selectColor;
out vec4 outColor;
void main() {
  if (u_mode == 1) {
    // 캔버스는 premultiplied alpha로 합성된다. 선 RGB도 알파만큼 미리 줄여야
    // 반투명 선이 배경 위에서 원래 팔레트보다 밝게 번지지 않는다.
    outColor = vec4(u_wireColor.rgb * u_wireColor.a, u_wireColor.a);
    return;
  }
  if (u_mode == 2) {
    outColor = u_selectColor;
    return;
  }
  if (u_mode == 3) {
    // 깊이 프로브 — 창 깊이를 RGBA8 네 바이트에 나눠 담는다(probe()가 복원).
    vec4 enc = fract(gl_FragCoord.z * vec4(1.0, 255.0, 65025.0, 16581375.0));
    outColor = enc - enc.yzww * vec4(1.0 / 255.0, 1.0 / 255.0, 1.0 / 255.0, 0.0);
    return;
  }
  if (u_mode == 4) {
    // 오브젝트 ID 프로브 — (서브메시+1, 인스턴스)를 16비트씩. 0은 빈 곳.
    int s = u_submesh + 1;
    outColor = vec4(float(s & 255), float((s >> 8) & 255),
      float(v_instance & 255), float((v_instance >> 8) & 255)) / 255.0;
    return;
  }
  if (u_mode == 5) {
    outColor = vec4(1.0); // 윤곽 마스크.
    return;
  }
  vec3 n = u_flatNormals
    ? normalize(cross(dFdx(v_posView), dFdy(v_posView)))
    : normalize(v_nrmView);
  vec3 v = normalize(-v_posView);
  if (dot(n, v) < 0.0) n = -n;             // 양면 — 뒤집힌 면·열린 메시도 검게 안 죽는다.
  vec3 key = normalize(vec3(-0.4, 0.55, 0.73));
  float diff = max(dot(n, key), 0.0);
  float hemi = 0.5 + 0.5 * dot(n, u_upView);
  // 광택은 재질 유래(meshbin rgba의 a) — 강도와 하이라이트 조임을 함께 스케일한다. 무광
  // 재질(러프니스 1)에도 작은 하한을 둬 필렛·모서리 같은 미세 형상이 하이라이트로 읽히게 한다.
  float gloss = max(u_gloss, 0.38);
  float spec = pow(max(dot(n, normalize(key + v)), 0.0), mix(24.0, 128.0, gloss)) * (0.55 * gloss);
  vec3 lin = u_color * (0.16 + 0.67 * diff + 0.28 * hemi) + spec;
  outColor = vec4(pow(lin, vec3(1.0 / 2.2)), u_opacity);
}`;

// 선택 윤곽 — 마스크(선택 오브젝트만 그린 단일 샘플 텍스처)를 화면 전체에서 훑어, 마스크 밖이면서
// 반경 안에 마스크가 있는 픽셀만 칠한다. 가려진 부분까지 실루엣 전체가 보여 조립품 속 부품도 읽힌다.
const OUTLINE_VS = `#version 300 es
void main() {
  vec2 p = vec2(float((gl_VertexID << 1) & 2), float(gl_VertexID & 2));
  gl_Position = vec4(p * 2.0 - 1.0, 0.0, 1.0);
}`;

const OUTLINE_FS = `#version 300 es
precision highp float;
uniform sampler2D u_mask;
uniform float u_width;
uniform vec4 u_color;
uniform bool u_fast;
out vec4 outColor;
void main() {
  vec2 texel = 1.0 / vec2(textureSize(u_mask, 0));
  vec2 uv = gl_FragCoord.xy * texel;
  float inside = texture(u_mask, uv).r;
  if (inside >= 1.0) discard;
  float edge = 0.0;
  if (u_fast) {
    vec2 offset = texel * u_width;
    edge = max(texture(u_mask, uv + vec2(offset.x, 0.0)).r,
      texture(u_mask, uv - vec2(offset.x, 0.0)).r);
    edge = max(edge, texture(u_mask, uv + vec2(0.0, offset.y)).r);
    edge = max(edge, texture(u_mask, uv - vec2(0.0, offset.y)).r);
  } else {
    for (int i = 0; i < 16; i++) {
      float angle = float(i) * 0.39269908;
      vec2 dir = vec2(cos(angle), sin(angle)) * texel;
      edge = max(edge, texture(u_mask, uv + dir * u_width).r);
      edge = max(edge, texture(u_mask, uv + dir * u_width * 0.5).r);
    }
  }
  float alpha = edge * (1.0 - inside);
  if (alpha <= 0.0) discard;
  outColor = vec4(u_color.rgb, u_color.a * alpha);
}`;

/** CSS px 단위 윤곽 두께. */
const OUTLINE_WIDTH_CSS = 2;
const WIRE_OUTLINE_WIDTH_CSS = 1;

interface DrawUnit {
  submeshIndex: number;
  object: number;
  positionOffset: number;
  normalOffset: number | null;
  indexOffset: number;
  transformOffset: number;
  indexCount: number;
  wireIndexOffset: number;
  wireIndexCount: number;
  instanceCount: number;
  color: [number, number, number];
  /** 0(무광)~1 — meshbin rgba의 알파 자리(재질의 러프니스/스페큘러 유래). */
  gloss: number;
  opacity: number;
  /** instance들을 대표하는 모델 공간 중심 — 투명 draw unit의 후→전 정렬용. */
  center: [number, number, number];
  flatNormals: boolean;
  /** 숨기지 않은 인스턴스의 연속 구간 [시작, 개수] — 숨김이 없으면 전체 한 구간. */
  visibleRuns: [number, number][];
}

interface PackedMeshBuffers {
  vao: WebGLVertexArrayObject;
  positions: WebGLBuffer;
  normals: WebGLBuffer | null;
  indices: WebGLBuffer;
  transforms: WebGLBuffer;
}

export class MeshRenderer {
  private gl: WebGL2RenderingContext;
  private program: WebGLProgram;
  private uMvp: WebGLUniformLocation;
  private uMv: WebGLUniformLocation;
  private uColor: WebGLUniformLocation;
  private uGloss: WebGLUniformLocation;
  private uOpacity: WebGLUniformLocation;
  private uUpView: WebGLUniformLocation;
  private uFlat: WebGLUniformLocation;
  private uMode: WebGLUniformLocation;
  private uInstanceBase: WebGLUniformLocation;
  private uSubmesh: WebGLUniformLocation;
  private outlineProgram: WebGLProgram;
  private uOutlineWidth: WebGLUniformLocation;
  private uOutlineColor: WebGLUniformLocation;
  private uOutlineFast: WebGLUniformLocation;
  private emptyVao: WebGLVertexArrayObject;
  private units: DrawUnit[] = [];
  private meshBuffers: PackedMeshBuffers | null = null;
  private wireIndexBuffer: WebGLBuffer | null = null;
  private wireBufferMode: MeshViewMode | null = null;
  private mesh: MeshData | null = null;
  private viewMode: MeshViewMode = "solid";
  private selection: MeshPick | null = null;
  /** objectKey 집합. */
  private hidden = new Set<string>();
  /** objectKey 집합 — null이면 솔로 없음. */
  private solo: Set<string> | null = null;
  private outlined: readonly MeshObjectRef[] = [];
  private model = identity();
  private sourceCenter: [number, number, number] = [0, 0, 0];
  // 4x MSAA 오프스크린 타깃 — 기본 프레임버퍼의 antialias 속성은 WebView2에서 보장이
  // 없어(꺼진 채 올 수 있다) 명시적 멀티샘플 렌더버퍼로 강제한다. 크기 불일치 시 재생성.
  private msaa: { fbo: WebGLFramebuffer; color: WebGLRenderbuffer; depth: WebGLRenderbuffer; w: number; h: number } | null = null;
  private probeFbo: { fbo: WebGLFramebuffer; color: WebGLRenderbuffer; depth: WebGLRenderbuffer } | null = null;
  private maskTarget: { fbo: WebGLFramebuffer; texture: WebGLTexture; depth: WebGLRenderbuffer; w: number; h: number } | null = null;
  /** 카메라 핏의 기준 — Y-up 변환 후의 바운딩 구. */
  center: [number, number, number] = [0, 0, 0];
  radius = 1;

  constructor(private canvas: HTMLCanvasElement) {
    // antialias:false — AA는 아래 명시적 MSAA 타깃이 담당한다(이중 적용 방지).
    const gl = canvas.getContext("webgl2", { antialias: false, alpha: true });
    if (!gl) throw new Error("webgl2 unavailable");
    this.gl = gl;
    this.program = link(gl, VS, FS);
    this.uMvp = gl.getUniformLocation(this.program, "u_mvp")!;
    this.uMv = gl.getUniformLocation(this.program, "u_mv")!;
    this.uColor = gl.getUniformLocation(this.program, "u_color")!;
    this.uGloss = gl.getUniformLocation(this.program, "u_gloss")!;
    this.uOpacity = gl.getUniformLocation(this.program, "u_opacity")!;
    this.uUpView = gl.getUniformLocation(this.program, "u_upView")!;
    this.uFlat = gl.getUniformLocation(this.program, "u_flatNormals")!;
    this.uMode = gl.getUniformLocation(this.program, "u_mode")!;
    this.uInstanceBase = gl.getUniformLocation(this.program, "u_instanceBase")!;
    this.uSubmesh = gl.getUniformLocation(this.program, "u_submesh")!;
    this.outlineProgram = link(gl, OUTLINE_VS, OUTLINE_FS);
    this.uOutlineWidth = gl.getUniformLocation(this.outlineProgram, "u_width")!;
    this.uOutlineColor = gl.getUniformLocation(this.outlineProgram, "u_color")!;
    this.uOutlineFast = gl.getUniformLocation(this.outlineProgram, "u_fast")!;
    this.emptyVao = gl.createVertexArray()!;
    gl.useProgram(this.outlineProgram);
    gl.uniform1i(gl.getUniformLocation(this.outlineProgram, "u_mask"), 0);
    gl.useProgram(this.program);
    gl.uniform4fv(gl.getUniformLocation(this.program, "u_wireColor"), hexToRgba(MODEL_WIREFRAME_LINE));
    gl.uniform4fv(gl.getUniformLocation(this.program, "u_selectColor"), hexToRgba(MODEL_SELECTED_TRIANGLE));
    gl.enable(gl.DEPTH_TEST);
    gl.clearColor(0, 0, 0, 0); // 배경은 CSS 소유 — 캔버스는 투명.
  }

  /** WebGL 컨텍스트는 생성된 캔버스에 영구히 묶인다. 호출부가 조건부 DOM 전환 뒤 남은
   * 렌더러를 새 캔버스에 재사용하지 않도록 현재 소유 대상을 확인한다. */
  isBoundTo(canvas: HTMLCanvasElement): boolean {
    return this.canvas === canvas;
  }

  setMesh(mesh: MeshData, upAxis: ModelUpAxis = mesh.zUp ? "Z" : "Y") {
    const gl = this.gl;
    this.clearUnits();
    this.mesh = mesh;
    this.selection = null;
    this.sourceCenter = mid(mesh.bboxMin, mesh.bboxMax);
    this.setUpAxis(upAxis);
    this.radius = Math.max(1e-6, dist3(mesh.bboxMin, mesh.bboxMax) / 2);

    const positionBytes = mesh.submeshes.reduce((total, s) => total + s.positions.byteLength, 0);
    const normalBytes = mesh.submeshes.reduce((total, s) => total + (s.normals?.byteLength ?? 0), 0);
    const indexBytes = mesh.submeshes.reduce((total, s) => total + s.indices.byteLength, 0);
    const transformBytes = mesh.submeshes.reduce((total, s) => total + s.transforms.byteLength, 0);
    const vao = gl.createVertexArray()!;
    gl.bindVertexArray(vao);
    const allocate = (target: number, bytes: number) => {
      const buffer = gl.createBuffer()!;
      gl.bindBuffer(target, buffer);
      gl.bufferData(target, bytes, gl.STATIC_DRAW);
      return buffer;
    };
    const positions = allocate(gl.ARRAY_BUFFER, positionBytes);
    const normals = normalBytes > 0 ? allocate(gl.ARRAY_BUFFER, normalBytes) : null;
    const indices = allocate(gl.ELEMENT_ARRAY_BUFFER, indexBytes);
    const transforms = allocate(gl.ARRAY_BUFFER, transformBytes);
    this.meshBuffers = { vao, positions, normals, indices, transforms };

    let positionOffset = 0;
    let normalOffset = 0;
    let indexOffset = 0;
    let transformOffset = 0;
    for (let submeshIndex = 0; submeshIndex < mesh.submeshes.length; submeshIndex++) {
      const s = mesh.submeshes[submeshIndex]!;
      gl.bindBuffer(gl.ARRAY_BUFFER, positions);
      gl.bufferSubData(gl.ARRAY_BUFFER, positionOffset, s.positions);
      const unitNormalOffset = s.normals ? normalOffset : null;
      if (s.normals) {
        gl.bindBuffer(gl.ARRAY_BUFFER, normals);
        gl.bufferSubData(gl.ARRAY_BUFFER, normalOffset, s.normals);
      }
      gl.bindBuffer(gl.ELEMENT_ARRAY_BUFFER, indices);
      gl.bufferSubData(gl.ELEMENT_ARRAY_BUFFER, indexOffset, s.indices);
      gl.bindBuffer(gl.ARRAY_BUFFER, transforms);
      gl.bufferSubData(gl.ARRAY_BUFFER, transformOffset, s.transforms);
      this.units.push({
        submeshIndex,
        positionOffset,
        normalOffset: unitNormalOffset,
        indexOffset,
        transformOffset,
        indexCount: s.indices.length,
        wireIndexOffset: 0,
        wireIndexCount: 0,
        instanceCount: s.transforms.length / 16,
        // sRGB 색을 선형으로 — 셰이더가 선형에서 조명하고 마지막에 감마 인코드한다.
        color: [(s.rgba[0] / 255) ** 2.2, (s.rgba[1] / 255) ** 2.2, (s.rgba[2] / 255) ** 2.2],
        gloss: s.rgba[3] / 255,
        opacity: s.opacity / 255,
        center: instanceCenter(s.transforms, positionCenter(s.positions)),
        flatNormals: !s.normals,
        visibleRuns: [[0, s.transforms.length / 16]],
        object: s.object,
      });
      positionOffset += s.positions.byteLength;
      normalOffset += s.normals?.byteLength ?? 0;
      indexOffset += s.indices.byteLength;
      transformOffset += s.transforms.byteLength;
    }
    gl.bindVertexArray(null);
  }

  /** 선택·숨김할 오브젝트가 둘 이상인가 — 하나뿐이면 선택할 의미가 없다. 서브메시 헤더만 본다. */
  get hasMultipleObjects(): boolean {
    const first = this.units[0];
    return !!first && (first.instanceCount > 1 || this.units.some((unit) => unit.object !== first.object));
  }

  get triangleCount(): number {
    return this.mesh?.submeshes.reduce(
      (total, submesh) => total + (submesh.indices.length / 3) * (submesh.transforms.length / 16),
      0,
    ) ?? 0;
  }

  /** 와이어 인덱스는 디버그 뷰를 실제로 켰을 때만 만든다. */
  setViewMode(mode: MeshViewMode): boolean {
    if (mode !== "solid" && !this.ensureWireframeBuffer(mode)) {
      this.viewMode = "solid";
      return false;
    }
    this.viewMode = mode;
    if (mode === "solid") this.disposeWireframeBuffer();
    return true;
  }

  setSelection(selection: MeshPick | null) {
    this.selection = selection;
  }

  /** 윤곽을 그릴 오브젝트들(다중 선택은 합친 실루엣 하나) — 숨긴 오브젝트여도 그린다(숨김 목록
   * 호버 미리보기). */
  setOutlined(objects: readonly MeshObjectRef[]) {
    this.outlined = objects;
  }

  /** 보이는 오브젝트 규칙을 받아 서브메시별 표시 구간을 다시 만든다 — hidden은 끄고, solo가
   * 있으면 그 밖의 전부를 끈다(둘은 겹친다: 솔로 안에서 또 숨길 수 있다). */
  setVisibility(hidden: readonly MeshObjectRef[], solo: readonly MeshObjectRef[] | null) {
    this.hidden = new Set(hidden.map(objectKey));
    this.solo = solo ? new Set(solo.map(objectKey)) : null;
    for (const unit of this.units) {
      const runs: [number, number][] = [];
      let start = -1;
      for (let instance = 0; instance <= unit.instanceCount; instance++) {
        const visible = instance < unit.instanceCount
          && this.isVisible({ object: unit.object, instanceIndex: instance });
        if (visible && start < 0) start = instance;
        if (!visible && start >= 0) {
          runs.push([start, instance - start]);
          start = -1;
        }
      }
      unit.visibleRuns = runs;
    }
  }

  private isVisible(object: MeshObjectRef): boolean {
    const key = objectKey(object);
    return !this.hidden.has(key) && (!this.solo || this.solo.has(key));
  }

  /** 모델 정점은 그대로 두고 표시용 모델 행렬만 바꾼다. 선택한 원본 축이 세계 Y-up이 된다. */
  setUpAxis(axis: ModelUpAxis) {
    this.model = axis === "X"
      ? rotationZ(Math.PI / 2)
      : axis === "Z"
        ? rotationX(-Math.PI / 2)
        : identity();
    this.center = transformedPoint(this.model, this.sourceCenter);
  }

  /** 캔버스 백버퍼를 CSS 크기 × dpr로 — 변화 없으면 no-op. */
  resize(cssWidth: number, cssHeight: number, dpr: number) {
    const w = Math.max(1, Math.round(cssWidth * dpr));
    const h = Math.max(1, Math.round(cssHeight * dpr));
    if (this.canvas.width !== w || this.canvas.height !== h) {
      this.canvas.width = w;
      this.canvas.height = h;
    }
  }

  /** 한 프레임을 그리고 실제로 표시 가능한 draw와 WebGL 성공이 있었는지 돌려준다. 호출자는
   * true인 프레임만 썸네일로 발행한다. withViewState=false는 표지용 — 와이어·진단 선택·윤곽·
   * 숨김 같은 이 세션의 보기 상태를 빼고 전체 표면만 그린다. */
  render(cam: CameraState, withViewState = true): boolean {
    const gl = this.gl;
    const { width, height } = this.canvas;
    gl.bindFramebuffer(gl.FRAMEBUFFER, this.msaaTarget(width, height));
    gl.drawBuffers([gl.COLOR_ATTACHMENT0]);
    gl.viewport(0, 0, width, height);
    gl.clear(gl.COLOR_BUFFER_BIT | gl.DEPTH_BUFFER_BIT);
    if (this.units.length === 0) {
      this.blitToScreen(width, height);
      return false;
    }
    const { view, proj } = this.cameraMatrices(cam, width, height);
    const mv = mul(view, this.model);
    const mvp = mul(proj, mv);
    gl.useProgram(this.program);
    gl.uniformMatrix4fv(this.uMvp, false, mvp);
    gl.uniformMatrix4fv(this.uMv, false, mv);
    // 세계 위쪽(Y)의 뷰 공간 방향 = 뷰 회전 행렬의 둘째 열 — 반구광의 기준축.
    gl.uniform3f(this.uUpView, view[4] ?? 0, view[5] ?? 0, view[6] ?? 0);
    const buffers = this.meshBuffers!;
    gl.bindVertexArray(buffers.vao);
    let drew = false;
    const bindUnit = (u: DrawUnit, transformOffset?: number) => this.bindUnit(u, transformOffset);
    const runsOf = (u: DrawUnit): [number, number][] =>
      withViewState ? u.visibleRuns : [[0, u.instanceCount]];
    const drawSolid = (u: DrawUnit) => {
      if (this.drawRuns(u, runsOf(u), gl.TRIANGLES, u.indexCount, u.indexOffset)) drew = true;
    };
    const diagnostics = withViewState && this.viewMode !== "solid";
    gl.uniform1i(this.uMode, diagnostics ? 1 : 0);
    gl.disable(gl.BLEND);
    gl.depthMask(true);
    if (diagnostics && this.wireIndexBuffer) {
      // 깊이 패스는 색상 출력 대상을 끈다. colorMask만으로 가리면 일부 WebGL/MSAA
      // 조합에서 와이어 색이 삼각형 전체에 기록되어 면이 채워진 것처럼 보인다.
      // 표면 깊이를 먼저 쓴 뒤, 앞쪽에 있는 선만 같은 깊이 버퍼로 그린다.
      gl.bindBuffer(gl.ELEMENT_ARRAY_BUFFER, buffers.indices);
      gl.drawBuffers([gl.NONE]);
      for (const u of this.units) {
        if (u.opacity > 0) drawSolid(u);
      }
      gl.drawBuffers([gl.COLOR_ATTACHMENT0]);
      gl.bindBuffer(gl.ELEMENT_ARRAY_BUFFER, this.wireIndexBuffer);
      gl.uniform1i(this.uMode, 1);
      gl.depthFunc(gl.LEQUAL);
      for (const u of this.units) {
        if (u.opacity <= 0) continue;
        if (this.drawRuns(u, runsOf(u), gl.LINES, u.wireIndexCount, u.wireIndexOffset)) drew = true;
      }
      gl.depthFunc(gl.LESS);
    } else {
      gl.bindBuffer(gl.ELEMENT_ARRAY_BUFFER, buffers.indices);
      for (const u of this.units) {
        if (u.opacity >= 1) drawSolid(u);
      }
      const transparent = this.units
        .filter((unit) => unit.opacity > 0 && unit.opacity < 1 && runsOf(unit).length > 0)
        // view 공간에서 더 음수인 것이 멀다. 불투명 depth 뒤에 먼 솔리드부터 합성한다.
        .sort((a, b) => transformedPoint(mv, a.center)[2] - transformedPoint(mv, b.center)[2]);
      if (transparent.length > 0) {
        gl.enable(gl.BLEND);
        gl.blendFunc(gl.SRC_ALPHA, gl.ONE_MINUS_SRC_ALPHA);
        gl.depthMask(false);
        for (const u of transparent) drawSolid(u);
        gl.depthMask(true);
        gl.disable(gl.BLEND);
      }
    }
    if (this.viewMode === "wireframe" && diagnostics && this.wireIndexBuffer) {
      this.drawSceneOutline(mvp, width, height);
    }
    if (withViewState && this.selection) {
      const selected = this.selection;
      const unit = this.units[selected.submeshIndex];
      if (unit) {
        gl.bindBuffer(gl.ELEMENT_ARRAY_BUFFER, buffers.indices);
        bindUnit(unit, unit.transformOffset + selected.instanceIndex * 64);
        gl.uniform1i(this.uInstanceBase, selected.instanceIndex);
        gl.uniform1i(this.uMode, 2);
        gl.depthFunc(gl.LEQUAL);
        gl.enable(gl.POLYGON_OFFSET_FILL);
        gl.polygonOffset(-1, -1);
        gl.drawElementsInstanced(
          gl.TRIANGLES,
          3,
          gl.UNSIGNED_INT,
          unit.indexOffset + selected.triangleIndex * 12,
          1,
        );
        gl.disable(gl.POLYGON_OFFSET_FILL);
        gl.depthFunc(gl.LESS);
      }
    }
    if (withViewState && this.outlined.length > 0) this.drawOutline(this.outlined, mvp, width, height);
    gl.bindVertexArray(null);
    this.blitToScreen(width, height);
    // 숨김·솔로로 보이는 게 없는 프레임은 빈 화면이 정답이지 렌더 실패가 아니다.
    const emptiedByView = withViewState && (this.hidden.size > 0 || this.solo !== null);
    return (drew || emptiedByView) && !gl.isContextLost() && gl.getError() === gl.NO_ERROR;
  }

  /** 화면 좌표에서 가장 가까운 보이는 삼각형을 CPU에서 찾는다. 디버그 클릭 때만 실행된다. */
  pick(clientX: number, clientY: number, cam: CameraState): MeshPick | null {
    const mesh = this.mesh;
    const rect = this.canvas.getBoundingClientRect();
    if (!mesh || rect.width <= 0 || rect.height <= 0) return null;
    const { view, proj } = this.cameraMatrices(cam, rect.width, rect.height);
    const inverse = invert(mul(proj, view));
    if (!inverse) return null;
    const ndcX = ((clientX - rect.left) / rect.width) * 2 - 1;
    const ndcY = 1 - ((clientY - rect.top) / rect.height) * 2;
    const origin = unproject(inverse, ndcX, ndcY, -1);
    const end = unproject(inverse, ndcX, ndcY, 1);
    const direction = normalize3(sub3(end, origin));
    let nearest = Infinity;
    let picked: MeshPick | null = null;

    for (let submeshIndex = 0; submeshIndex < mesh.submeshes.length; submeshIndex++) {
      const submesh = mesh.submeshes[submeshIndex]!;
      for (let instanceIndex = 0; instanceIndex < submesh.transforms.length / 16; instanceIndex++) {
        const object = this.units[submeshIndex]?.object ?? submeshIndex;
        if (!this.isVisible({ object, instanceIndex })) continue;
        const transformOffset = instanceIndex * 16;
        for (let at = 0; at < submesh.indices.length; at += 3) {
          const ia = submesh.indices[at] ?? 0;
          const ib = submesh.indices[at + 1] ?? 0;
          const ic = submesh.indices[at + 2] ?? 0;
          const localVertices: [Point3, Point3, Point3] = [
            pointAt(submesh.positions, ia),
            pointAt(submesh.positions, ib),
            pointAt(submesh.positions, ic),
          ];
          const modelVertices = localVertices.map((point) =>
            transformedPoint(submesh.transforms, point, transformOffset)) as [Point3, Point3, Point3];
          const displayVertices = modelVertices.map((point) =>
            transformedPoint(this.model, point)) as [Point3, Point3, Point3];
          const hit = rayTriangle(origin, direction, displayVertices);
          if (!hit || hit.distance >= nearest) continue;
          nearest = hit.distance;
          const edgeLengths: [number, number, number] = [
            dist3(modelVertices[0], modelVertices[1]),
            dist3(modelVertices[1], modelVertices[2]),
            dist3(modelVertices[2], modelVertices[0]),
          ];
          const area = triangleArea(modelVertices);
          const longest = Math.max(...edgeLengths);
          const denominator = edgeLengths.reduce((sum, edge) => sum + edge * edge, 0);
          picked = {
            submeshIndex,
            instanceIndex,
            triangleIndex: at / 3,
            vertexIndices: [ia, ib, ic],
            localVertices,
            modelVertices,
            modelPoint: barycentricPoint(modelVertices, hit.barycentric),
            edgeLengths,
            area,
            aspectRatio: area > 0 ? (longest * longest) / (2 * area) : Infinity,
            quality: denominator > 0 ? (4 * Math.sqrt(3) * area) / denominator : 0,
          };
        }
      }
    }
    return picked;
  }

  /** 화면 좌표 아래의 점(표시 공간, Y-up)과 그것이 표면인지. 표면이 없으면 target 깊이의 뷰
   * 평면 위 점 — 궤도 중심·줌 방향·패닝 깊이의 기준이다. 숨긴 오브젝트는 표면이 아니다.
   * 메시가 없으면 null. */
  probe(clientX: number, clientY: number, cam: CameraState): { point: Point3; onSurface: boolean } | null {
    const pass = this.pixelPass(clientX, clientY, cam, 3);
    if (!pass) return null;
    const { pixel, ndcX, ndcY, inverse, proj } = pass;
    // 클리어값(0,0,0,0)은 깊이 0 — near 평면은 클리핑되므로 표면 픽셀이 될 수 없다.
    const depth = (pixel[0] ?? 0) / 255 + (pixel[1] ?? 0) / 65025
      + (pixel[2] ?? 0) / 16581375 + (pixel[3] ?? 0) / 4228250625;
    if (depth > 0) return { point: unproject(inverse, ndcX, ndcY, depth * 2 - 1), onSurface: true };
    // target은 뷰 좌표 (0,0,-dist)라 NDC z가 닫힌 식으로 나온다.
    const targetNdcZ = -(proj[10] ?? 0) + (proj[14] ?? 0) / cam.dist;
    return { point: unproject(inverse, ndcX, ndcY, targetNdcZ), onSurface: false };
  }

  /** 화면 좌표 아래에 보이는 오브젝트. 빈 곳이면 null. */
  pickObject(clientX: number, clientY: number, cam: CameraState): MeshObjectRef | null {
    const pixel = this.pixelPass(clientX, clientY, cam, 4)?.pixel;
    if (!pixel) return null;
    const unit = this.units[(pixel[0] ?? 0) + (pixel[1] ?? 0) * 256 - 1];
    if (!unit) return null;
    return { object: unit.object, instanceIndex: (pixel[2] ?? 0) + (pixel[3] ?? 0) * 256 };
  }

  /** 커서 픽셀 하나만 1×1 오프스크린 타깃에 래스터해 RGBA를 읽는다(mode 3=깊이, 4=오브젝트 ID).
   * 클립 공간을 커서 픽셀 창으로 확대하는 행렬을 투영 앞에 곱하므로 정점 비용만 든다 — 상호작용
   * 시작·휠·클릭 때만 호출. */
  private pixelPass(clientX: number, clientY: number, cam: CameraState, mode: 3 | 4) {
    const gl = this.gl;
    const rect = this.canvas.getBoundingClientRect();
    const { width, height } = this.canvas;
    if (!this.meshBuffers || rect.width <= 0 || rect.height <= 0 || width <= 0 || height <= 0) return null;
    const ndcX = ((clientX - rect.left) / rect.width) * 2 - 1;
    const ndcY = 1 - ((clientY - rect.top) / rect.height) * 2;
    const { view, proj } = this.cameraMatrices(cam, width, height);
    const inverse = invert(mul(proj, view));
    if (!inverse) return null;
    // 픽셀 창 행렬: NDC에서 커서를 원점으로 옮기고 x를 width배, y를 height배 늘리면 커서
    // 픽셀 하나가 NDC [-1,1]² 전체(=1×1 뷰포트)가 된다. 동차 좌표라 w를 함께 곱한다.
    const pixelWindow = identity();
    pixelWindow[0] = width;
    pixelWindow[5] = height;
    pixelWindow[12] = -width * ndcX;
    pixelWindow[13] = -height * ndcY;
    gl.bindFramebuffer(gl.FRAMEBUFFER, this.probeTarget());
    gl.viewport(0, 0, 1, 1);
    gl.clear(gl.COLOR_BUFFER_BIT | gl.DEPTH_BUFFER_BIT);
    gl.useProgram(this.program);
    gl.uniformMatrix4fv(this.uMvp, false, mulChain(pixelWindow, proj, view, this.model));
    gl.uniform1i(this.uMode, mode);
    gl.disable(gl.BLEND);
    gl.depthMask(true);
    gl.bindVertexArray(this.meshBuffers.vao);
    gl.bindBuffer(gl.ELEMENT_ARRAY_BUFFER, this.meshBuffers.indices);
    for (const unit of this.units) {
      if (unit.opacity <= 0) continue;
      gl.uniform1i(this.uSubmesh, unit.submeshIndex);
      this.drawRuns(unit, unit.visibleRuns, gl.TRIANGLES, unit.indexCount, unit.indexOffset);
    }
    gl.bindVertexArray(null);
    const pixel = new Uint8Array(4);
    gl.readPixels(0, 0, 1, 1, gl.RGBA, gl.UNSIGNED_BYTE, pixel);
    gl.bindFramebuffer(gl.FRAMEBUFFER, null);
    return { pixel, ndcX, ndcY, inverse, proj };
  }

  /** 인스턴스 구간마다 transform 포인터를 옮겨 그린다. 그린 게 있으면 true. */
  private drawRuns(u: DrawUnit, runs: [number, number][], primitive: number, count: number, offset: number): boolean {
    const gl = this.gl;
    for (const [start, instances] of runs) {
      this.bindUnit(u, u.transformOffset + start * 64);
      gl.uniform1i(this.uInstanceBase, start);
      gl.drawElementsInstanced(primitive, count, gl.UNSIGNED_INT, offset, instances);
    }
    return runs.length > 0;
  }

  /** 보이는 모델 전체의 바깥 실루엣만 얇게 보강한다. 선택 윤곽과 달리 마스크는 한 번만 그린다. */
  private drawSceneOutline(mvp: Mat4, width: number, height: number) {
    const gl = this.gl;
    if (!this.msaa) return;
    const mask = this.outlineMask(width, height);
    gl.bindFramebuffer(gl.FRAMEBUFFER, mask.fbo);
    gl.clear(gl.COLOR_BUFFER_BIT | gl.DEPTH_BUFFER_BIT);
    gl.useProgram(this.program);
    gl.uniformMatrix4fv(this.uMvp, false, mvp);
    gl.uniform1i(this.uMode, 5);
    gl.bindVertexArray(this.meshBuffers!.vao);
    gl.bindBuffer(gl.ELEMENT_ARRAY_BUFFER, this.meshBuffers!.indices);
    let drew = false;
    for (const unit of this.units) {
      if (unit.opacity > 0 && this.drawRuns(unit, unit.visibleRuns, gl.TRIANGLES, unit.indexCount, unit.indexOffset)) {
        drew = true;
      }
    }
    gl.bindFramebuffer(gl.FRAMEBUFFER, this.msaa.fbo);
    if (drew) this.compositeOutline(mask.texture, width, WIRE_OUTLINE_WIDTH_CSS, MODEL_WIREFRAME_OUTLINE, true);
    gl.useProgram(this.program);
    gl.bindVertexArray(this.meshBuffers!.vao);
  }

  /** 오브젝트들을 마스크 텍스처에 따로 그린 뒤 윤곽 패스로 MSAA 타깃에 합성한다. */
  private drawOutline(objects: readonly MeshObjectRef[], mvp: Mat4, width: number, height: number) {
    const gl = this.gl;
    if (!this.msaa) return;
    const mask = this.outlineMask(width, height);
    gl.bindFramebuffer(gl.FRAMEBUFFER, mask.fbo);
    gl.clear(gl.COLOR_BUFFER_BIT | gl.DEPTH_BUFFER_BIT);
    gl.useProgram(this.program);
    gl.uniformMatrix4fv(this.uMvp, false, mvp);
    gl.uniform1i(this.uMode, 5);
    gl.bindVertexArray(this.meshBuffers!.vao);
    gl.bindBuffer(gl.ELEMENT_ARRAY_BUFFER, this.meshBuffers!.indices);
    for (const unit of this.units) {
      for (const object of objects) {
        if (object.object !== unit.object || object.instanceIndex >= unit.instanceCount) continue;
        this.drawRuns(unit, [[object.instanceIndex, 1]], gl.TRIANGLES, unit.indexCount, unit.indexOffset);
      }
    }

    gl.bindFramebuffer(gl.FRAMEBUFFER, this.msaa.fbo);
    this.compositeOutline(mask.texture, width, OUTLINE_WIDTH_CSS, MODEL_OBJECT_OUTLINE, false);
  }

  private compositeOutline(texture: WebGLTexture, width: number, cssWidth: number, color: string, fast: boolean) {
    const gl = this.gl;
    gl.useProgram(this.outlineProgram);
    gl.uniform1f(this.uOutlineWidth, cssWidth * (width / Math.max(1, this.canvas.clientWidth)));
    gl.uniform4fv(this.uOutlineColor, hexToRgba(color));
    gl.uniform1i(this.uOutlineFast, fast ? 1 : 0);
    gl.activeTexture(gl.TEXTURE0);
    gl.bindTexture(gl.TEXTURE_2D, texture);
    gl.bindVertexArray(this.emptyVao);
    gl.disable(gl.DEPTH_TEST);
    gl.enable(gl.BLEND);
    gl.blendFunc(gl.SRC_ALPHA, gl.ONE_MINUS_SRC_ALPHA);
    gl.drawArrays(gl.TRIANGLES, 0, 3);
    gl.disable(gl.BLEND);
    gl.enable(gl.DEPTH_TEST);
    gl.bindTexture(gl.TEXTURE_2D, null);
  }

  /** 윤곽 마스크 타깃 — 캔버스 크기, 크기가 바뀌었을 때만 재생성. 선형 필터가 윤곽 가장자리를 무르게 한다. */
  private outlineMask(w: number, h: number) {
    if (this.maskTarget && this.maskTarget.w === w && this.maskTarget.h === h) return this.maskTarget;
    this.disposeOutlineMask();
    const gl = this.gl;
    const texture = gl.createTexture()!;
    gl.bindTexture(gl.TEXTURE_2D, texture);
    gl.texStorage2D(gl.TEXTURE_2D, 1, gl.R8, w, h);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
    gl.bindTexture(gl.TEXTURE_2D, null);
    const depth = gl.createRenderbuffer()!;
    gl.bindRenderbuffer(gl.RENDERBUFFER, depth);
    gl.renderbufferStorage(gl.RENDERBUFFER, gl.DEPTH_COMPONENT24, w, h);
    const fbo = gl.createFramebuffer()!;
    gl.bindFramebuffer(gl.FRAMEBUFFER, fbo);
    gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, texture, 0);
    gl.framebufferRenderbuffer(gl.FRAMEBUFFER, gl.DEPTH_ATTACHMENT, gl.RENDERBUFFER, depth);
    this.maskTarget = { fbo, texture, depth, w, h };
    return this.maskTarget;
  }

  private disposeOutlineMask() {
    if (!this.maskTarget) return;
    this.gl.deleteFramebuffer(this.maskTarget.fbo);
    this.gl.deleteTexture(this.maskTarget.texture);
    this.gl.deleteRenderbuffer(this.maskTarget.depth);
    this.maskTarget = null;
  }

  /** view = 이동(-dist) · Rx(pitch) · Ry(yaw) · 이동(-target). near·far는 눈에서 본 모델
   * 바운딩 구에 딱 붙여 깊이 정밀도를 아낀다(z-파이팅 방지). 기준은 궤도 중심이 아니라 모델 구다 —
   * 커서 방향 줌·패닝으로 target이 모델에서 벗어나도 모델 전체가 항상 깊이 범위 안에 든다. 눈이
   * 구 안에 들어가면 near는 궤도 거리의 1%(보고 있는 표면 앞)까지 내리되, far 대비 1e-5 아래로는
   * 안 내려 깊이 정밀도가 무너지지 않게 한다. */
  private cameraMatrices(cam: CameraState, width: number, height: number): { view: Mat4; proj: Mat4 } {
    const view = mulChain(
      translation(0, 0, -cam.dist),
      rotationX(cam.pitch),
      rotationY(cam.yaw),
      translation(-cam.target[0], -cam.target[1], -cam.target[2]),
    );
    const reach = this.radius * 1.05;
    const depth = -transformedPoint(view, this.center)[2];
    const far = Math.max(depth + reach, reach * 0.01);
    const near = Math.max(depth - reach, far * 1e-5, Math.min(cam.dist, far) * 0.01);
    const proj = perspective(Math.PI / 4, width / Math.max(1, height), near, far);
    return { view, proj };
  }

  private bindUnit(u: DrawUnit, transformOffset = u.transformOffset) {
    const gl = this.gl;
    const buffers = this.meshBuffers!;
    gl.uniform3f(this.uColor, u.color[0], u.color[1], u.color[2]);
    gl.uniform1f(this.uGloss, u.gloss);
    gl.uniform1f(this.uOpacity, u.opacity);
    gl.uniform1i(this.uFlat, u.flatNormals ? 1 : 0);
    gl.bindBuffer(gl.ARRAY_BUFFER, buffers.positions);
    gl.enableVertexAttribArray(0);
    gl.vertexAttribPointer(0, 3, gl.FLOAT, false, 0, u.positionOffset);
    if (u.normalOffset === null) {
      gl.disableVertexAttribArray(1);
    } else {
      gl.bindBuffer(gl.ARRAY_BUFFER, buffers.normals);
      gl.enableVertexAttribArray(1);
      gl.vertexAttribPointer(1, 3, gl.FLOAT, false, 0, u.normalOffset);
    }
    gl.bindBuffer(gl.ARRAY_BUFFER, buffers.transforms);
    for (let column = 0; column < 4; column++) {
      const location = 2 + column;
      gl.enableVertexAttribArray(location);
      gl.vertexAttribPointer(location, 4, gl.FLOAT, false, 64, transformOffset + column * 16);
      gl.vertexAttribDivisor(location, 1);
    }
  }

  /** 깊이 프로브용 1×1 타깃 — 한 번 만들어 재사용. */
  private probeTarget(): WebGLFramebuffer {
    if (this.probeFbo) return this.probeFbo.fbo;
    const gl = this.gl;
    const color = gl.createRenderbuffer()!;
    gl.bindRenderbuffer(gl.RENDERBUFFER, color);
    gl.renderbufferStorage(gl.RENDERBUFFER, gl.RGBA8, 1, 1);
    const depth = gl.createRenderbuffer()!;
    gl.bindRenderbuffer(gl.RENDERBUFFER, depth);
    gl.renderbufferStorage(gl.RENDERBUFFER, gl.DEPTH_COMPONENT24, 1, 1);
    const fbo = gl.createFramebuffer()!;
    gl.bindFramebuffer(gl.FRAMEBUFFER, fbo);
    gl.framebufferRenderbuffer(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.RENDERBUFFER, color);
    gl.framebufferRenderbuffer(gl.FRAMEBUFFER, gl.DEPTH_ATTACHMENT, gl.RENDERBUFFER, depth);
    this.probeFbo = { fbo, color, depth };
    return fbo;
  }

  private disposeProbeTarget() {
    if (!this.probeFbo) return;
    this.gl.deleteFramebuffer(this.probeFbo.fbo);
    this.gl.deleteRenderbuffer(this.probeFbo.color);
    this.gl.deleteRenderbuffer(this.probeFbo.depth);
    this.probeFbo = null;
  }

  private ensureWireframeBuffer(mode: MeshViewMode): boolean {
    if (this.wireIndexBuffer && this.wireBufferMode === mode) return true;
    this.disposeWireframeBuffer();
    if (!this.mesh || !this.meshBuffers) return false;
    try {
      const count = this.mesh.submeshes.reduce(
        (total, submesh) => total + ((mode === "wireframe" ? submesh.wireIndices?.length : undefined)
          ?? submesh.indices.length * 2), 0,
      );
      const lines = new Uint32Array(count);
      let cursor = 0;
      for (let submeshIndex = 0; submeshIndex < this.mesh.submeshes.length; submeshIndex++) {
        const submesh = this.mesh.submeshes[submeshIndex]!;
        const unit = this.units[submeshIndex]!;
        unit.wireIndexOffset = cursor * 4;
        if (mode === "wireframe" && submesh.wireIndices) {
          lines.set(submesh.wireIndices, cursor);
          cursor += submesh.wireIndices.length;
          unit.wireIndexCount = submesh.wireIndices.length;
          continue;
        }
        for (let at = 0; at < submesh.indices.length; at += 3) {
          const a = submesh.indices[at] ?? 0;
          const b = submesh.indices[at + 1] ?? 0;
          const c = submesh.indices[at + 2] ?? 0;
          lines[cursor++] = a;
          lines[cursor++] = b;
          lines[cursor++] = b;
          lines[cursor++] = c;
          lines[cursor++] = c;
          lines[cursor++] = a;
        }
        unit.wireIndexCount = cursor - unit.wireIndexOffset / 4;
      }
      const buffer = this.gl.createBuffer();
      if (!buffer) return false;
      this.gl.bindVertexArray(this.meshBuffers.vao);
      this.gl.bindBuffer(this.gl.ELEMENT_ARRAY_BUFFER, buffer);
      this.gl.bufferData(this.gl.ELEMENT_ARRAY_BUFFER, lines, this.gl.STATIC_DRAW);
      this.gl.bindBuffer(this.gl.ELEMENT_ARRAY_BUFFER, this.meshBuffers.indices);
      this.gl.bindVertexArray(null);
      this.wireIndexBuffer = buffer;
      this.wireBufferMode = mode;
      if (this.gl.getError() === this.gl.NO_ERROR) return true;
      this.disposeWireframeBuffer();
      return false;
    } catch {
      this.disposeWireframeBuffer();
      return false;
    }
  }

  private disposeWireframeBuffer() {
    if (!this.wireIndexBuffer) return;
    this.gl.deleteBuffer(this.wireIndexBuffer);
    this.wireIndexBuffer = null;
    this.wireBufferMode = null;
  }

  /** 캔버스 크기의 4x MSAA 타깃 — 크기가 바뀌었을 때만 재생성. */
  private msaaTarget(w: number, h: number): WebGLFramebuffer {
    const gl = this.gl;
    if (this.msaa && this.msaa.w === w && this.msaa.h === h) return this.msaa.fbo;
    this.disposeMsaa();
    const samples = Math.min(4, gl.getParameter(gl.MAX_SAMPLES) as number);
    const color = gl.createRenderbuffer()!;
    gl.bindRenderbuffer(gl.RENDERBUFFER, color);
    gl.renderbufferStorageMultisample(gl.RENDERBUFFER, samples, gl.RGBA8, w, h);
    const depth = gl.createRenderbuffer()!;
    gl.bindRenderbuffer(gl.RENDERBUFFER, depth);
    gl.renderbufferStorageMultisample(gl.RENDERBUFFER, samples, gl.DEPTH_COMPONENT24, w, h);
    const fbo = gl.createFramebuffer()!;
    gl.bindFramebuffer(gl.FRAMEBUFFER, fbo);
    gl.framebufferRenderbuffer(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.RENDERBUFFER, color);
    gl.framebufferRenderbuffer(gl.FRAMEBUFFER, gl.DEPTH_ATTACHMENT, gl.RENDERBUFFER, depth);
    this.msaa = { fbo, color, depth, w, h };
    return fbo;
  }

  private blitToScreen(w: number, h: number) {
    const gl = this.gl;
    gl.bindFramebuffer(gl.READ_FRAMEBUFFER, this.msaa!.fbo);
    gl.bindFramebuffer(gl.DRAW_FRAMEBUFFER, null);
    gl.blitFramebuffer(0, 0, w, h, 0, 0, w, h, gl.COLOR_BUFFER_BIT, gl.NEAREST);
    gl.bindFramebuffer(gl.FRAMEBUFFER, null);
  }

  private disposeMsaa() {
    if (!this.msaa) return;
    this.gl.deleteFramebuffer(this.msaa.fbo);
    this.gl.deleteRenderbuffer(this.msaa.color);
    this.gl.deleteRenderbuffer(this.msaa.depth);
    this.msaa = null;
  }

  dispose() {
    this.clearUnits();
    this.disposeMsaa();
    this.disposeProbeTarget();
    this.disposeOutlineMask();
    this.gl.deleteVertexArray(this.emptyVao);
    this.gl.deleteProgram(this.outlineProgram);
    this.gl.deleteProgram(this.program);
    // 컨텍스트 즉시 반납 — 배치 표지 생성이 모델마다 뷰어(=캔버스+컨텍스트)를 갈아끼우므로,
    // GC에 맡기면 브라우저의 컨텍스트 상한(~16개)에 닿아 가장 오래된 컨텍스트가 강제 상실된다.
    // 그게 보이는 미리보기의 캔버스면 렌더는 끝났는데 화면이 백지가 된다.
    this.gl.getExtension("WEBGL_lose_context")?.loseContext();
  }

  private clearUnits() {
    this.disposeWireframeBuffer();
    if (this.meshBuffers) {
      this.gl.deleteBuffer(this.meshBuffers.positions);
      if (this.meshBuffers.normals) this.gl.deleteBuffer(this.meshBuffers.normals);
      this.gl.deleteBuffer(this.meshBuffers.indices);
      this.gl.deleteBuffer(this.meshBuffers.transforms);
      this.gl.deleteVertexArray(this.meshBuffers.vao);
      this.meshBuffers = null;
    }
    this.units = [];
    this.mesh = null;
    this.selection = null;
    this.hidden = new Set();
    this.solo = null;
    this.outlined = [];
  }
}

function objectKey(object: MeshObjectRef): string {
  return `${object.object}:${object.instanceIndex}`;
}

/** #RRGGBB / #RRGGBBAA → 0~1 vec4(알파 생략 시 1). */
function hexToRgba(hex: string): [number, number, number, number] {
  const channel = (at: number) => parseInt(hex.slice(at, at + 2), 16) / 255;
  return [channel(1), channel(3), channel(5), hex.length >= 9 ? channel(7) : 1];
}

function link(gl: WebGL2RenderingContext, vs: string, fs: string): WebGLProgram {
  const compile = (type: number, src: string) => {
    const sh = gl.createShader(type)!;
    gl.shaderSource(sh, src);
    gl.compileShader(sh);
    return sh;
  };
  const program = gl.createProgram()!;
  gl.attachShader(program, compile(gl.VERTEX_SHADER, vs));
  gl.attachShader(program, compile(gl.FRAGMENT_SHADER, fs));
  gl.linkProgram(program);
  if (!gl.getProgramParameter(program, gl.LINK_STATUS)) {
    throw new Error(gl.getProgramInfoLog(program) ?? "shader link failed");
  }
  return program;
}

// ── 최소 행렬 도구(열 우선 mat4) — 이 파일 밖에서 쓸 일이 없어 비공개 ──────────────

type Mat4 = Float32Array;

function identity(): Mat4 {
  return new Float32Array([1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1]);
}

function translation(x: number, y: number, z: number): Mat4 {
  const m = identity();
  m[12] = x;
  m[13] = y;
  m[14] = z;
  return m;
}

function rotationX(a: number): Mat4 {
  const m = identity();
  const c = Math.cos(a), s = Math.sin(a);
  m[5] = c;
  m[6] = s;
  m[9] = -s;
  m[10] = c;
  return m;
}

function rotationY(a: number): Mat4 {
  const m = identity();
  const c = Math.cos(a), s = Math.sin(a);
  m[0] = c;
  m[2] = -s;
  m[8] = s;
  m[10] = c;
  return m;
}

function rotationZ(a: number): Mat4 {
  const m = identity();
  const c = Math.cos(a), s = Math.sin(a);
  m[0] = c;
  m[1] = s;
  m[4] = -s;
  m[5] = c;
  return m;
}

function perspective(fovY: number, aspect: number, near: number, far: number): Mat4 {
  const f = 1 / Math.tan(fovY / 2);
  const m = new Float32Array(16);
  m[0] = f / aspect;
  m[5] = f;
  m[10] = (far + near) / (near - far);
  m[11] = -1;
  m[14] = (2 * far * near) / (near - far);
  return m;
}

function mul(a: Mat4, b: Mat4): Mat4 {
  const out = new Float32Array(16);
  for (let col = 0; col < 4; col++) {
    for (let row = 0; row < 4; row++) {
      let sum = 0;
      for (let k = 0; k < 4; k++) sum += (a[k * 4 + row] ?? 0) * (b[col * 4 + k] ?? 0);
      out[col * 4 + row] = sum;
    }
  }
  return out;
}

function mulChain(...ms: Mat4[]): Mat4 {
  return ms.reduce(mul);
}

function invert(matrix: Mat4): Mat4 | null {
  const out = new Float32Array(16);
  const m = matrix;
  const b00 = (m[0] ?? 0) * (m[5] ?? 0) - (m[1] ?? 0) * (m[4] ?? 0);
  const b01 = (m[0] ?? 0) * (m[6] ?? 0) - (m[2] ?? 0) * (m[4] ?? 0);
  const b02 = (m[0] ?? 0) * (m[7] ?? 0) - (m[3] ?? 0) * (m[4] ?? 0);
  const b03 = (m[1] ?? 0) * (m[6] ?? 0) - (m[2] ?? 0) * (m[5] ?? 0);
  const b04 = (m[1] ?? 0) * (m[7] ?? 0) - (m[3] ?? 0) * (m[5] ?? 0);
  const b05 = (m[2] ?? 0) * (m[7] ?? 0) - (m[3] ?? 0) * (m[6] ?? 0);
  const b06 = (m[8] ?? 0) * (m[13] ?? 0) - (m[9] ?? 0) * (m[12] ?? 0);
  const b07 = (m[8] ?? 0) * (m[14] ?? 0) - (m[10] ?? 0) * (m[12] ?? 0);
  const b08 = (m[8] ?? 0) * (m[15] ?? 0) - (m[11] ?? 0) * (m[12] ?? 0);
  const b09 = (m[9] ?? 0) * (m[14] ?? 0) - (m[10] ?? 0) * (m[13] ?? 0);
  const b10 = (m[9] ?? 0) * (m[15] ?? 0) - (m[11] ?? 0) * (m[13] ?? 0);
  const b11 = (m[10] ?? 0) * (m[15] ?? 0) - (m[11] ?? 0) * (m[14] ?? 0);
  let determinant = b00 * b11 - b01 * b10 + b02 * b09 + b03 * b08 - b04 * b07 + b05 * b06;
  if (Math.abs(determinant) < 1e-12) return null;
  determinant = 1 / determinant;
  out[0] = ((m[5] ?? 0) * b11 - (m[6] ?? 0) * b10 + (m[7] ?? 0) * b09) * determinant;
  out[1] = ((m[2] ?? 0) * b10 - (m[1] ?? 0) * b11 - (m[3] ?? 0) * b09) * determinant;
  out[2] = ((m[13] ?? 0) * b05 - (m[14] ?? 0) * b04 + (m[15] ?? 0) * b03) * determinant;
  out[3] = ((m[10] ?? 0) * b04 - (m[9] ?? 0) * b05 - (m[11] ?? 0) * b03) * determinant;
  out[4] = ((m[6] ?? 0) * b08 - (m[4] ?? 0) * b11 - (m[7] ?? 0) * b07) * determinant;
  out[5] = ((m[0] ?? 0) * b11 - (m[2] ?? 0) * b08 + (m[3] ?? 0) * b07) * determinant;
  out[6] = ((m[14] ?? 0) * b02 - (m[12] ?? 0) * b05 - (m[15] ?? 0) * b01) * determinant;
  out[7] = ((m[8] ?? 0) * b05 - (m[10] ?? 0) * b02 + (m[11] ?? 0) * b01) * determinant;
  out[8] = ((m[4] ?? 0) * b10 - (m[5] ?? 0) * b08 + (m[7] ?? 0) * b06) * determinant;
  out[9] = ((m[1] ?? 0) * b08 - (m[0] ?? 0) * b10 - (m[3] ?? 0) * b06) * determinant;
  out[10] = ((m[12] ?? 0) * b04 - (m[13] ?? 0) * b02 + (m[15] ?? 0) * b00) * determinant;
  out[11] = ((m[9] ?? 0) * b02 - (m[8] ?? 0) * b04 - (m[11] ?? 0) * b00) * determinant;
  out[12] = ((m[5] ?? 0) * b07 - (m[4] ?? 0) * b09 - (m[6] ?? 0) * b06) * determinant;
  out[13] = ((m[0] ?? 0) * b09 - (m[1] ?? 0) * b07 + (m[2] ?? 0) * b06) * determinant;
  out[14] = ((m[13] ?? 0) * b01 - (m[12] ?? 0) * b03 - (m[14] ?? 0) * b00) * determinant;
  out[15] = ((m[8] ?? 0) * b03 - (m[9] ?? 0) * b01 + (m[10] ?? 0) * b00) * determinant;
  return out;
}

function unproject(inverse: Mat4, x: number, y: number, z: number): Point3 {
  const w = (inverse[3] ?? 0) * x + (inverse[7] ?? 0) * y + (inverse[11] ?? 0) * z + (inverse[15] ?? 0);
  const divisor = Math.abs(w) > 1e-12 ? w : 1;
  return [
    ((inverse[0] ?? 0) * x + (inverse[4] ?? 0) * y + (inverse[8] ?? 0) * z + (inverse[12] ?? 0)) / divisor,
    ((inverse[1] ?? 0) * x + (inverse[5] ?? 0) * y + (inverse[9] ?? 0) * z + (inverse[13] ?? 0)) / divisor,
    ((inverse[2] ?? 0) * x + (inverse[6] ?? 0) * y + (inverse[10] ?? 0) * z + (inverse[14] ?? 0)) / divisor,
  ];
}

function pointAt(positions: Float32Array, index: number): Point3 {
  const at = index * 3;
  return [positions[at] ?? 0, positions[at + 1] ?? 0, positions[at + 2] ?? 0];
}

function sub3(a: Point3, b: Point3): Point3 {
  return [a[0] - b[0], a[1] - b[1], a[2] - b[2]];
}

function dot3(a: Point3, b: Point3): number {
  return a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
}

function cross3(a: Point3, b: Point3): Point3 {
  return [
    a[1] * b[2] - a[2] * b[1],
    a[2] * b[0] - a[0] * b[2],
    a[0] * b[1] - a[1] * b[0],
  ];
}

function normalize3(value: Point3): Point3 {
  const length = Math.hypot(...value);
  return length > 1e-12 ? [value[0] / length, value[1] / length, value[2] / length] : [0, 0, -1];
}

function rayTriangle(
  origin: Point3,
  direction: Point3,
  vertices: [Point3, Point3, Point3],
): { distance: number; barycentric: Point3 } | null {
  const edge1 = sub3(vertices[1], vertices[0]);
  const edge2 = sub3(vertices[2], vertices[0]);
  const p = cross3(direction, edge2);
  const determinant = dot3(edge1, p);
  const scale = Math.hypot(...edge1) * Math.hypot(...edge2);
  if (scale === 0 || Math.abs(determinant) <= scale * 1e-12) return null;
  const inverse = 1 / determinant;
  const t = sub3(origin, vertices[0]);
  const u = dot3(t, p) * inverse;
  if (u < 0 || u > 1) return null;
  const q = cross3(t, edge1);
  const v = dot3(direction, q) * inverse;
  if (v < 0 || u + v > 1) return null;
  const distance = dot3(edge2, q) * inverse;
  return distance > 0 ? { distance, barycentric: [1 - u - v, u, v] } : null;
}

function barycentricPoint(vertices: [Point3, Point3, Point3], weights: Point3): Point3 {
  return [
    vertices[0][0] * weights[0] + vertices[1][0] * weights[1] + vertices[2][0] * weights[2],
    vertices[0][1] * weights[0] + vertices[1][1] * weights[1] + vertices[2][1] * weights[2],
    vertices[0][2] * weights[0] + vertices[1][2] * weights[1] + vertices[2][2] * weights[2],
  ];
}

function triangleArea(vertices: [Point3, Point3, Point3]): number {
  return Math.hypot(...cross3(sub3(vertices[1], vertices[0]), sub3(vertices[2], vertices[0]))) / 2;
}

function mid(a: [number, number, number], b: [number, number, number]): [number, number, number] {
  return [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2, (a[2] + b[2]) / 2];
}

function dist3(a: [number, number, number], b: [number, number, number]): number {
  return Math.hypot(b[0] - a[0], b[1] - a[1], b[2] - a[2]);
}

function positionCenter(positions: Float32Array): [number, number, number] {
  const min: [number, number, number] = [Infinity, Infinity, Infinity];
  const max: [number, number, number] = [-Infinity, -Infinity, -Infinity];
  for (let at = 0; at < positions.length; at += 3) {
    for (let axis = 0; axis < 3; axis++) {
      const value = positions[at + axis] ?? 0;
      min[axis] = Math.min(min[axis] ?? Infinity, value);
      max[axis] = Math.max(max[axis] ?? -Infinity, value);
    }
  }
  return mid(min, max);
}

function transformedPoint(
  matrix: Float32Array,
  point: [number, number, number],
  offset = 0,
): [number, number, number] {
  const [x, y, z] = point;
  return [
    (matrix[offset] ?? 0) * x + (matrix[offset + 4] ?? 0) * y + (matrix[offset + 8] ?? 0) * z + (matrix[offset + 12] ?? 0),
    (matrix[offset + 1] ?? 0) * x + (matrix[offset + 5] ?? 0) * y + (matrix[offset + 9] ?? 0) * z + (matrix[offset + 13] ?? 0),
    (matrix[offset + 2] ?? 0) * x + (matrix[offset + 6] ?? 0) * y + (matrix[offset + 10] ?? 0) * z + (matrix[offset + 14] ?? 0),
  ];
}

function instanceCenter(
  transforms: Float32Array,
  localCenter: [number, number, number],
): [number, number, number] {
  const center: [number, number, number] = [0, 0, 0];
  const count = Math.max(1, transforms.length / 16);
  for (let offset = 0; offset < transforms.length; offset += 16) {
    const point = transformedPoint(transforms, localCenter, offset);
    center[0] += point[0];
    center[1] += point[1];
    center[2] += point[2];
  }
  center[0] /= count;
  center[1] /= count;
  center[2] /= count;
  return center;
}
