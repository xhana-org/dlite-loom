import { For, Show } from "solid-js";
import { kindLabel } from "../state/graph";
import { work as w } from "../state/workspaceStore";
import { height, ports, width } from "./ports";
import * as css from "./Graph.css";

export const dockHeight = 34;
export const dockIndent = 10;
export type Placement = { key: string; id: string; host?: string; x: number; y: number; height: number };

const project = w.state.project;

function feature(value: string, action?: string) {
  const script = project.scripts.find((s) => s.id === value);
  return script?.actions?.find((a) => a.id === action)?.name ?? script?.path;
}

/** A node card. Stacked cards (with host) are compact rows under their role. */
export function Card(props: {
  card: Placement;
  ghost?: boolean;
  onPointerDown?: (e: PointerEvent) => void;
  /** Pressing the invisible ring around a card starts a connection, like a right-drag. */
  onConnect?: (e: PointerEvent) => void;
  /** Port a connection is currently being dragged from. */
  activePort?: number;
  onDblClick?: () => void;
}) {
  const ring = 20;
  const halo = () => {
    const h = props.card.height, x = -ring, y = -ring, wd = width + ring * 2, ht = h + ring * 2;
    return `M${x} ${y}h${wd}v${ht}h${-wd}Z M0 0v${h}h${width}v${-h}Z`;
  };
  const node = () => project.nodes.find((n) => n.id === props.card.id);
  const stacked = () => props.card.host !== undefined || (props.ghost && props.card.height === dockHeight);
  const summary = () => {
    const n = node();
    if (n?.kind !== "Model") return n?.name ?? "";
    return (n.choices?.filter((c) => !c.off).length ?? 0) + "개 모델";
  };
  return (
    <Show when={node()}>
      <g
        data-node={props.card.id}
        data-host={props.card.host}
        class={[css.card({ kind: node()?.kind ?? "Skill" }), { [css.ghost]: !!props.ghost }]}
        data-active={!props.ghost && w.state.session.selected.includes(props.card.id) && !w.state.session.edge
          ? "true" : "false"}
        transform={`translate(${props.card.x} ${props.card.y})`}
        onPointerDown={(e) => props.onPointerDown?.(e)}
        onDblClick={() => props.onDblClick?.()}
      >
        <Show
          when={!stacked()}
          fallback={
            <>
              <rect width={width - dockIndent} height={dockHeight} rx="7" />
              <circle cx="14" cy={dockHeight / 2} r="4" />
              <text x="26" y={dockHeight / 2 + 4} class={css.kind}>
                {kindLabel(node()?.kind ?? "Skill")}
              </text>
              <text x="76" y={dockHeight / 2 + 4} class={css.feature}>{summary().slice(0, 12)}</text>
            </>
          }
        >
          <rect width={width} height={height(node()?.stack.length ?? 0)} rx="9" />
          <circle cx="16" cy="19" r="4" />
          <text x="28" y="24" class={css.kind}>{kindLabel(node()?.kind ?? "Skill")}</text>
          <text x="12" y="49" class={css.name}>{summary().slice(0, 16)}</text>
          <For each={node()?.stack ?? []} keyed={(i) => i.id}>
            {(item, i) => (
              <text x="12" y={76 + i() * 22} class={css.feature}>
                ─ {item().kind === "Script" && project.scripts.find((s) => s.id === item().value)?.reference
                  ? "Reference" : item().kind} ·{" "}
                {(item().kind === "Script" ? feature(item().value, item().action) : item().value)?.slice(0, 9)}
              </text>
            )}
          </For>
          <Show when={!props.ghost && props.onConnect}>
            <g class={css.halo} onPointerDown={(e) => { e.stopPropagation(); props.onConnect?.(e); }}>
              <path d={halo()} fill-rule="evenodd" />
              <For each={ports({ x: 0, y: 0, height: props.card.height })} keyed={false}>
                {(p, i) => <circle cx={p().x} cy={p().y} r="5"
                  data-active={props.activePort === i ? "true" : "false"} />}
              </For>
            </g>
          </Show>
        </Show>
      </g>
    </Show>
  );
}
