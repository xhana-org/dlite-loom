import { NumberStepper } from "../../../shared/components/NumberStepper";
import { PropertyField } from "./PropertyField";
import { Show } from "solid-js";
import { work as w } from "../state/workspaceStore";
import { kindAt, references } from "../state/graph";
import { MAX_ROUND_TRIPS, ROUND_TRIPS } from "../state/blocks";
import * as css from "./Routing.css";

export function Routing() {
  const edge = () => w.edge;
  const reference = () => !!edge() && references(w.state.rules, w.state.preset, edge()!);
  const roles = () => !!edge() && kindAt(w.state.preset, edge()!.from) === "Role" && kindAt(w.state.preset, edge()!.to) === "Role";
  /** One end of the connection: what that role writes in to every agent it talks to. Editing it edits the role. */
  const Sender = (props: { from: string; to: string }) => (
    <div class={css.direction}>
      <span class={css.directionHead}>{props.from} → {props.to}</span>
      <PropertyField owner={props.from} kind="messageLang"/>
      <PropertyField owner={props.from} kind="messageFormat"/>
    </div>
  );
  return (
    <div class={css.section}>
      <strong>{edge()?.from} → {edge()?.to}</strong>
      <Show when={reference()} fallback={
        <Show when={w.state.session.edge} keyed>{(_edgeKey) =>
          <Show when={roles()}>
            <Sender from={edge()!.from} to={edge()!.to}/>
            <Sender from={edge()!.to} to={edge()!.from}/>
            <div class={css.property}>
              <span class={css.propertyName}>
                <span class={css.titleLine}><b>워커 간 왕복 한도</b></span>
                <small>xhana</small>
              </span>
              <NumberStepper
                label="워커 간 왕복 한도"
                value={edge()?.roundTrips ?? ROUND_TRIPS}
                min={1}
                max={MAX_ROUND_TRIPS}
                fallback={ROUND_TRIPS}
                unit="회"
                save={turns => { if (edge()) w.roundTrips({ edge: w.state.session.edge! }, turns); }}
              />
            </div>
          </Show>}
        </Show>
      }>
        <span class={css.note}>문서 참조 · 이름, 경로, 설명을 전달합니다.</span>
      </Show>
    </div>
  );
}
