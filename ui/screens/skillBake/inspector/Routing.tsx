import { PropertyField } from "./PropertyField";
import { Show } from "solid-js";
import { work as w } from "../state/workspaceStore";
import { kindAt, references } from "../state/graph";
import { parseRoundTrips, roundTripsField, ROUND_TRIPS } from "../state/blocks";
import * as css from "./Routing.css";

export function Routing() {
  const edge = () => w.edge;
  const reference = () => !!edge() && references(w.state.rules, w.state.preset, edge()!);
  const roles = () => !!edge() && kindAt(w.state.preset, edge()!.from) === "Role" && kindAt(w.state.preset, edge()!.to) === "Role";
  /** One end of the connection: what that role writes in to every agent it talks to. Editing it edits the role. */
  const Sender = (props: { from: string; to: string }) => (
    <div class={css.direction}>
      <span class={css.muted}>{props.from} → {props.to}</span>
      <PropertyField owner={props.from} kind="messageLang"/>
      <PropertyField owner={props.from} kind="messageFormat"/>
    </div>
  );
  return (
    <div class={css.section}>
      <strong>{edge()?.from} → {edge()?.to}</strong>
      <Show when={reference()} fallback={
        <Show when={w.state.session.edge} keyed>{(_edgeKey) =>
          <div class={css.edgeFields}>
            <Show when={roles()}>
              <Sender from={edge()!.from} to={edge()!.to}/>
              <Sender from={edge()!.to} to={edge()!.from}/>
              <PropertyField field={roundTripsField} hint="xhana" value={String(edge()?.roundTrips ?? ROUND_TRIPS)}
                onChange={text => { const turns = parseRoundTrips(text); if (turns && edge()) w.roundTrips({ edge: w.state.session.edge! }, turns); }}/>
            </Show>
          </div>}
        </Show>
      }>
        <span class={css.muted}>문서 참조 · 이름, 경로, 설명을 전달합니다.</span>
      </Show>
    </div>
  );
}
