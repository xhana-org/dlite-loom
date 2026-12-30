import { createEffect, For, Show } from "solid-js";
import { dynamic } from "@solidjs/web";
import { at, held, idOf, isList, kindLabel, LISTS, PLUGINS } from "../state/graph";
import { NODE_KINDS } from "../../../shared/nodeKinds";
import { work as w } from "../state/workspaceStore";
import type { Kind } from "../../../services/bake";
import { ports, width } from "./ports";
import * as css from "./Card.css";

export const dockHeight = 34;
export const dockIndent = 10;
export type Placement = { key: string; id: string; host?: string; parentKey?: string; root?: string; depth?: number; x: number; y: number; height: number };

const listLabel = (kind?: Kind) => kind === "Model" ? "models" : isList(kind) ? LISTS[kind].word : "";

/** The kind's icon, its top left corner at (x, y). */
function KindIcon(props: { kind: Kind; x: number; y: number; size: number }) {
  const Icon = dynamic(() => NODE_KINDS[props.kind].icon);
  // Entry fans out downwards from the top of the graph.
  const turn = () => props.kind === "Entry"
    ? `rotate(180 ${props.x + props.size / 2} ${props.y + props.size / 2})`
    : undefined;
  return <g transform={turn()}>
    <Icon class={css.icon} x={props.x} y={props.y} size={props.size} aria-hidden="true" />
  </g>;
}

/** A count in a pill whose right edge is `right`, centred on `y`. */
function Chip(props: { value: number; right: number; y: number }) {
  const w = () => 16 + 6 * String(props.value).length;
  return <g class={css.chip}>
    <rect x={props.right - w()} y={props.y - 9} width={w()} height={18} rx={9} />
    <text x={props.right - w() / 2} y={props.y + 4} text-anchor="middle">{props.value}</text>
  </g>;
}

/** A node card. Stacked cards (with host) are compact rows under their role. */
export function Card(props: {
  card: Placement;
  position: { x: number; y: number };
  ghost?: boolean;
  shifting?: boolean;
  connecting?: boolean;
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
  const node = () => at(w.state.preset, props.card.id);
  let group: SVGGElement | undefined;
  const place = (el: SVGGElement, x: number, y: number) => {
    el.style.transform = `translate(${x}px, ${y}px)`;
  };
  createEffect(
    () => [Boolean(node()), props.position.x, props.position.y] as const,
    ([shown, x, y]) => { if (shown && group) place(group, x, y); },
  );
  /** A list shows no id: its card reads its kind, and a chip how many it holds. */
  const shared = () => isList(node()?.kind);
  const kind = () => kindLabel(node()?.kind ?? "Skill");
  const picks = () => {
    const n = node();
    return n && "list" in n ? held(n) : 0;
  };
  const stacked = () => props.card.host !== undefined || (props.ghost && props.card.height === dockHeight);
  const cardWidth = () => stacked() ? width - dockIndent * (props.card.depth ?? 1) : width;
  const title = (x:number,y:number,length:number) => (
    <Show when={!shared()}>
      <text x={x} y={y} class={stacked() ? css.feature : css.name}>{idOf(props.card.id).slice(0,length)}</text>
    </Show>
  );
  const linked = () => {
    if (props.ghost) return false;
    const h = w.hovered;
    if (!h || h.source !== "doc") return false;
    if (h.path === props.card.id) return true;
    const n = node();
    if (n?.kind === "Plugin") return props.card.host === w.page?.path && n.list.plugins.some((name) => h.path === `${PLUGINS}.${name}`);
    return n?.kind === "Command" && h.path.startsWith(props.card.id + ".");
  };
  return (
    <Show when={node()}>
      <g
        ref={el => { group = el; place(el, props.position.x, props.position.y); }}
        data-node={props.card.id}
        data-shifting={props.shifting ? "true" : undefined}
        data-connecting={props.connecting ? "true" : "false"}
        data-linked={linked() ? "true" : undefined}
        data-host={props.card.host}
        class={[css.card({ tone: NODE_KINDS[node()?.kind ?? "Skill"].tone }), { [css.ghost]: !!props.ghost }]}
        data-active={!props.ghost && w.state.session.selected.includes(props.card.id) && !w.state.session.edge
          ? "true" : "false"}
        onPointerEnter={() => { if (!props.ghost) w.hover(props.card.id, "graph"); }}
        onPointerLeave={() => { if (!props.ghost && w.hovered?.source === "graph" && w.hovered.path === props.card.id) w.hover(null); }}
        onPointerDown={(e) => props.onPointerDown?.(e)}
        onDblClick={() => props.onDblClick?.()}
      >
        <Show
          when={!stacked()}
          fallback={
            <>
              <rect class={css.frame} width={cardWidth()} height={dockHeight} rx="8" />
              <KindIcon kind={node()!.kind} x={10} y={dockHeight / 2 - 7} size={14} />
              <Show when={!shared()} fallback={
                <>
                  <text x="30" y={dockHeight / 2 + 4.5} class={css.feature}>{listLabel(node()?.kind)}</text>
                  <Chip value={picks()} right={cardWidth() - 10} y={dockHeight / 2} />
                </>
              }>
                {title(30, dockHeight / 2 + 4.5, Math.max(10, 16 - (props.card.depth ?? 1)))}
              </Show>
            </>
          }
        >
          <rect class={css.frame} width={width} height={props.card.height} rx="10" />
          <rect class={css.accentBar} x={3} y={12} width={3} height={props.card.height - 24} rx={1.5} />
          <KindIcon kind={node()!.kind} x={14} y={13} size={13} />
          <text x="32" y="23.5" class={css.kind}>{kind()}</text>
          <Show when={!shared()} fallback={
            <>
              <text x="14" y="49" class={css.name}>{listLabel(node()?.kind)}</text>
              <Chip value={picks()} right={width - 12} y={44.5} />
            </>
          }>
            {title(14, 49, 16)}
          </Show>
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
