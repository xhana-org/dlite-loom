import type { DocumentNode } from "../../../services/bake";
import { PropertyField } from "./PropertyField";
import { Show, createMemo } from "solid-js";
import { work as w } from "../state/workspaceStore";
import { references } from "../state/graph";
import { parseRoundTrips, roundTripsField, ROUND_TRIPS } from "../state/blocks";
import * as css from "./Routing.css";

export function Routing() {
  const target = createMemo(
    () => w.state.project.nodes.find((n) => n.id === w.edge?.to),
    { name: "Routing.target" },
  );
  const reference = () => !!w.edge && references(w.state.rules, w.state.project, w.edge);
  const source = createMemo(
    () => w.state.project.nodes.find((n) => n.id === w.edge?.from),
    { name: "Routing.source" },
  );
  /** One end of the connection: what that node writes in to every agent it talks to. Editing it edits the node. */
  const Sender = (props: { from?: DocumentNode; to?: string }) => (
    <div class={css.direction}>
      <span class={css.muted}>{props.from?.name.text} → {props.to}</span>
      <Show when={props.from?.kind === "Role"}>
        <PropertyField owner={props.from?.id ?? ""} kind="MessageLang"/>
        <PropertyField owner={props.from?.id ?? ""} kind="MessageFormat"/>
      </Show>
    </div>
  );
  return (
    <div class={css.section}>
      <strong>
        {source()?.name.text} → {target()?.name.text}
      </strong>
      <Show when={reference()} fallback={
        <Show when={w.edge?.id} keyed>{(_edgeId) =>
          <div class={css.edgeFields}>
            <Sender from={source()} to={target()?.name.text}/>
            <Sender from={target()} to={source()?.name.text}/>
            <Show when={source()?.kind === "Role" && target()?.kind === "Role"}>
              <PropertyField field={roundTripsField} hint="xhana" value={String(w.edge?.roundTrips ?? ROUND_TRIPS)}
                onChange={text => { const turns = parseRoundTrips(text); if (turns && w.edge) w.roundTrips({ edge: w.edge.id }, turns); }}/>
            </Show>
          </div>}
        </Show>
      }>
        <span class={css.muted}>문서 참조 · 이름, 경로, 설명을 전달합니다.</span>
      </Show>
    </div>
  );
}
