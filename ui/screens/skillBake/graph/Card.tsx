import { createSignal, For, Show } from "solid-js";
import { cardItems, kindLabel } from "../state/graph";
import { NODE_KINDS } from "../../../shared/nodeKinds";
import { work as w } from "../state/workspaceStore";
import { ports, width } from "./ports";
import * as css from "./Card.css";

export const dockHeight = 34;
export const dockIndent = 10;
export type Placement = { key: string; id: string; host?: string; parentKey?: string; root?: string; depth?: number; x: number; y: number; height: number };

const project = w.state.project;

function feature(value: string, action?: string) {
  const script = project.scripts.find((s) => s.id === value);
  return script?.actions?.find((a) => a.id === action)?.name ?? script?.path;
}

/** A node card. Stacked cards (with host) are compact rows under their role. */
export function Card(props: {
  card: Placement;
  ghost?: boolean;
  receiving?: boolean;
  connecting?: boolean;
  onPointerDown?: (e: PointerEvent) => void;
  /** Pressing the invisible ring around a card starts a connection, like a right-drag. */
  onConnect?: (e: PointerEvent) => void;
  /** Port a connection is currently being dragged from. */
  activePort?: number;
  onDblClick?: () => void;
}) {
  const [editing, edit] = createSignal(false);
  const ring = 20;
  const halo = () => {
    const h = props.card.height, x = -ring, y = -ring, wd = width + ring * 2, ht = h + ring * 2;
    return `M${x} ${y}h${wd}v${ht}h${-wd}Z M0 0v${h}h${width}v${-h}Z`;
  };
  const node = () => project.nodes.find((n) => n.id === props.card.id);
  const stacked = () => props.card.host !== undefined || (props.ghost && props.card.height === dockHeight);
  const title = (x:number,y:number,length:number) => (
    <Show when={editing() && w.node?.id === props.card.id} fallback={
      <text x={x} y={y} class={stacked() ? css.feature : css.name}
        onPointerDown={e => {
          if (e.button || e.pointerType === "touch" || props.ghost || w.node?.id !== props.card.id || w.state.session.selected.length !== 1) return;
          e.stopPropagation();
          edit(true);
        }}>{node()?.name.text.slice(0,length)}</text>
    }>
      <foreignObject x={x} y={y-19} width={width-x-10} height={30}
        onPointerDown={e => e.stopPropagation()} onDblClick={e => e.stopPropagation()}>
        <input aria-label="노드 이름" value={node()?.name.text} ref={el => requestAnimationFrame(() => { el.focus(); el.select(); })}
          onBlur={e => { if (w.node?.id === props.card.id) w.rename(e.currentTarget.value); edit(false); }}
          onKeyDown={e => {
            if (e.isComposing) return;
            if (e.key === "Escape") e.currentTarget.value = node()?.name.text ?? "";
            if (["Escape","Enter"].includes(e.key)) e.currentTarget.blur();
          }}/>
      </foreignObject>
    </Show>
  );
  return (
    <Show when={node()}>
      <g
        data-node={props.card.id}
        data-receiving={props.receiving ? "true" : "false"}
        data-connecting={props.connecting ? "true" : "false"}
        data-host={props.card.host}
        class={[css.card({ tone: NODE_KINDS[node()?.kind ?? "Skill"].tone }), { [css.ghost]: !!props.ghost }]}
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
              <rect width={width - dockIndent * (props.card.depth ?? 1)} height={dockHeight} rx="7" />
              <circle cx="14" cy={dockHeight / 2} r="4" />
              <text x="26" y={dockHeight / 2 + 4} class={css.kind}>
                {kindLabel(node()?.kind ?? "Skill")}
              </text>
              {title(76,dockHeight/2+4,12)}
              <Show when={node()?.kind === "SharedSkill" && props.card.host}>
                <text x={width - dockIndent * (props.card.depth ?? 1) - 12} y={dockHeight / 2 + 4} text-anchor="end" class={css.kind}>
                  {project.nodes.find((n) => n.id === props.card.host)?.picks?.length ?? 0}
                </text>
              </Show>
            </>
          }
        >
          <rect width={width} height={props.card.height} rx="9" />
          <circle cx="16" cy="19" r="4" />
          <text x="28" y="24" class={css.kind}>{kindLabel(node()?.kind ?? "Skill")}</text>
          {title(12,49,16)}
          <For each={cardItems(node())} keyed={(i) => i.id}>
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
                {(p, i) => <circle cx={p().x} cy={p().y} r="2.5"
                  data-active={props.activePort === i ? "true" : "false"} />}
              </For>
            </g>
          </Show>
        </Show>
      </g>
    </Show>
  );
}
