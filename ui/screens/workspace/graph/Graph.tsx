import { inspectFiles, watchDrop } from "../../../services/external";
import { createSignal, onSettled, createMemo, For, Show } from "solid-js";
import { work as w } from "../state/workspaceStore";
import type { Point } from "../state/session";
import type { Edge } from "../../../services/bake";
import { bar, grow, muted } from "../Workspace.css";
import * as css from "./Graph.css";

const session = w.state.session,
  project = w.state.project;
const point = (e: PointerEvent) => ({ x: e.clientX, y: e.clientY });
const pos = (id: string): Point => session.positions[id] ?? { x: 0, y: 0 };
function curve(e: Edge) {
  const a = pos(e.from),
    b = pos(e.to);
  const sign = a.x <= b.x ? 1 : -1;
  const offset = sign * 7;
  const x = a.x + 82 + 82 * sign,
    y = a.y + 34 + offset;
  const end = b.x + 82 - 82 * sign;
  const bend = Math.max(32, Math.abs(end - x) / 2) * sign;
  if (Math.abs(b.x - a.x) < 185 && Math.abs(b.y - a.y) > 70) {
    const side = Math.max(a.x, b.x) + (a.y < b.y ? 200 : 240);
    return `M ${a.x + 164} ${y} C ${side} ${y} ${side} ${b.y + 34 + offset} ${b.x + 164} ${b.y + 34 + offset}`;
  }
  return `M ${x} ${y} C ${x + bend} ${y} ${end - bend} ${b.y + 34 + offset} ${end} ${b.y + 34 + offset}`;
}

export function Graph() {
  const linking = createMemo(() => session.gesture.type === "connect", {
    name: "Graph.linking",
  });
  const bounds = createMemo(
    () =>
      project.nodes.reduce(
        (box, n) => ({
          x: Math.max(box.x, pos(n.id).x + 230),
          y: Math.max(box.y, pos(n.id).y + 100 + 22 * n.stack.length),
        }),
        { x: 0, y: 0 },
      ),
    { name: "Graph.bounds" },
  );
  const [pending, setPending] = createSignal<string[]>([]);
  const [notice, setNotice] = createSignal("");
  let checking = false;
  const failed = () => setNotice(() => "파일을 확인할 수 없습니다.");
  onSettled(() => {
    let active = true;
    const stop = watchDrop(async (paths, point) => {
      if (!active || w.state.opening || !viewport) return;
      const scale = window.devicePixelRatio;
      const hit = document.elementFromPoint(point.x / scale, point.y / scale);
      if (!hit || !viewport.contains(hit)) return;
      if (checking || pending().length) {
        setNotice(() => "먼저 이전 파일의 연결을 마쳐 주세요.");
        return;
      }
      const target = hit.closest("[data-node]")?.getAttribute("data-node");
      const registry = () => project.scripts.filter((s) => s.body === undefined)
        .map((s): [string, string] => [s.id, s.path]);
      const before = registry();
      checking = true;
      setNotice(() => "파일 확인 중…");
      try {
        const files = await inspectFiles(paths, before);
        if (!active || w.state.opening) return;
        if (JSON.stringify(before) !== JSON.stringify(registry()) ||
            (target && !project.nodes.some((n) => n.id === target))) {
          setNotice(() => "등록 목록이나 노드가 바뀌었습니다. 다시 놓아 주세요.");
          return;
        }
        const ids = w.registerFiles(files);
        if (target && ids.length) w.attachFiles(ids, target);
        else setPending(() => ids);
        const skipped = files.length - ids.length;
        setNotice(() => skipped ? "누락 파일 또는 폴더 제외 " + skipped + "개" : "");
      } catch {
        if (active) failed();
      } finally {
        checking = false;
      }
    }, failed);
    return () => { active = false; stop?.(); };
  });
  let viewport: HTMLDivElement | undefined;
  return (
    <>
      <div class={bar}>
        <strong class={css.brand}>D-light Loom</strong>
        <span class={grow} />
        <For each={["Entry", "Role", "Agent", "Shared"] as const}>
          {(kind) => (
            <button
              onClick={() => {
                w.add(kind);
                requestAnimationFrame(() => {
                  const p = pos(session.document);
                  viewport?.scrollTo({ left: p.x - 40, top: p.y - 40 });
                });
              }}
            >
              ＋ {kind}
            </button>
          )}
        </For>
        <button
          aria-pressed={linking() ? "true" : "false"}
          disabled={!session.document}
          onClick={() => w.send({ type: linking() ? "cancel" : "connect" })}
        >
          {linking() ? "연결 취소" : "↗ 연결"}
        </button>
      </div>
      <div class={css.canvas} ref={viewport}>
        <svg
          width={bounds().x}
          height={bounds().y}
          class={css.svg}
          onPointerMove={(e) => {
            if (session.gesture.type === "move")
              w.send({ type: "move", point: point(e) });
          }}
          onPointerUp={() => w.send({ type: "end" })}
          onPointerCancel={() => w.send({ type: "cancel" })}
          onPointerDown={(e) => {
            if (e.target === e.currentTarget) w.send({ type: "cancel" });
          }}
        >
          <defs>
            <marker
              id="tip"
              markerWidth="6"
              markerHeight="6"
              refX="6"
              refY="3"
              orient="auto"
            >
              <path d="M0 0 L6 3 L0 6Z" fill="context-stroke" />
            </marker>
          </defs>
          <For each={project.edges} keyed={(e) => e.id}>
            {(edge) => (
              <g
                class={css.wire}
                data-active={session.edge === edge().id ? "true" : "false"}
                onClick={() => w.selectEdge(edge())}
              >
                <path
                  d={curve(edge())}
                  stroke="transparent"
                  stroke-width="16"
                />
                <path
                  d={curve(edge())}
                  stroke-dasharray={
                    edge().communicate
                      ? "none"
                      : edge().reference
                        ? "6 4"
                        : "2 6"
                  }
                  stroke="currentColor"
                  stroke-width="2"
                  marker-end="url(#tip)"
                />
              </g>
            )}
          </For>
          <For each={project.nodes} keyed={(n) => n.id}>
            {(node) => (
              <g
                data-node={node().id}
                class={css.card({ kind: node().kind })}
                data-active={
                  session.document === node().id && !session.edge
                    ? "true"
                    : "false"
                }
                transform={`translate(${pos(node().id).x} ${pos(node().id).y})`}
                onPointerDown={(e) => {
                  if (e.button !== 0) return;
                  e.currentTarget.setPointerCapture(e.pointerId);
                  w.pick(node().id, point(e));
                }}
              >
                <rect
                  width="164"
                  height={68 + 22 * node().stack.length}
                  rx="9"
                />
                <circle cx="16" cy="19" r="4" />
                <text x="28" y="24" class={css.kind}>
                  {node().kind}
                </text>
                <text x="12" y="49" class={css.name}>
                  {node().name.slice(0, 16)}
                </text>
                <For each={node().stack} keyed={(i) => i.id}>
                  {(item, i) => (
                    <text x="12" y={76 + i() * 22} class={css.feature}>
                      ─ {item().kind === "Script" && project.scripts.find((s) => s.id === item().value)?.reference
                        ? "Reference" : item().kind} ·{" "}
                      {(item().kind === "Script"
                        ? project.scripts.find((s) => s.id === item().value)
                            ?.path
                        : item().value
                      )?.slice(0, 9)}
                    </text>
                  )}
                </For>
              </g>
            )}
          </For>
        </svg>
      </div>
      <div class={[css.status, muted]}>
        <span role="status">{notice()}</span>
        <Show when={pending().length > 0}>
          <div class={bar}>
            <span>{pending().length}개 등록</span>
            <select aria-label="파일을 연결할 노드" onChange={(e) => {
              const id = e.currentTarget.value;
              if (!id) return;
              w.attachFiles(pending(), id);
              setPending(() => []);
              setNotice(() => "");
            }}>
              <option value="">연결할 노드 선택</option>
              <For each={project.nodes}>
                {(n) => <option value={n.id}>{n.name} · {n.id}</option>}
              </For>
            </select>
            <button onClick={() => { setPending(() => []); setNotice(() => ""); }}>등록만 유지</button>
          </div>
        </Show>
        <Show
          when={linking()}
          fallback={
            <>
              노드 {project.nodes.length}　연결 {project.edges.length}
              　·　파일을 노드나 빈 캔버스에 놓으세요.
            </>
          }
        >
          {w.node?.name} → 연결할 노드를 선택하세요.
        </Show>
      </div>
    </>
  );
}
