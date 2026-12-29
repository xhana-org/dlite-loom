import ChevronDown from "@lucide/solid/icons/chevron-down";
import Trash from "@lucide/solid/icons/trash";
import { checkId, commitId, ID_RULE } from "../state/idInput";
import { MatrixToggle } from "../../../shared/components/MatrixToggle";
import { NumberStepper } from "../../../shared/components/NumberStepper";
import { deletable, idOf, kindLabel, sectionOf } from "../state/graph";
import { isSystemNode } from "../../../shared/state/systemNodes";
import { MessageSettings } from "./MessageSettings";
import { PropertyField } from "./PropertyField";
import { MAX_ROUND_TRIPS, ROUND_TRIPS } from "../state/blocks";
import { CommandDocs } from "./CommandDocs";
import { PluginDocs } from "./PluginDocs";
import { ExecutionField } from "./ExecutionField";
import { Show } from "solid-js";
import { work as w } from "../state/workspaceStore";
import { Routing } from "./Routing";
import * as css from "./Inspector.css";

export function Inspector(props:{collapse:()=>void}) {
  const count = () => w.state.session.selected.length;
  const single = () => !w.edge && count() === 1 && w.node?.path === w.state.session.selected[0];
  const path = () => w.node?.path ?? "";
  /** A node in a section is named by its id there; the entry and a role's own lists are named by where they are. */
  const named = () => !!w.node && !!sectionOf(w.node.kind) && w.node.kind !== "CommandDoc";
  /** Built into the app: shown, never edited. */
  const system = () => isSystemNode(path());
  const notifyDone = () => Boolean(w.settingOf(path(), "notifyDone"));
  const peerRoundTrips = () => {
    const raw = w.settingOf(path(), "peerRoundTrips");
    return typeof raw === "number" ? raw : ROUND_TRIPS;
  };
  const removeLabel = () => (w.edge ? "연결 삭제" : count() > 1 ? "선택 삭제" : "노드 삭제");
  return (
    <>
      <div class={[css.bar, css.heading]}>
        <Show when={w.edge}><span class={css.kindChip}>연결</span><strong class={css.edgeTitle}>방향 연결</strong></Show>
        <Show when={single() && w.node} fallback={<span class={css.grow} />}>
          <span class={css.kindChip}>{kindLabel(w.node?.kind ?? "Role")}</span>
          <Show when={named()}>
            <div class={css.nodeHeading}>
              <input class={css.title} aria-label="노드 이름" readonly={system()} data-tip={system() ? "앱에 내장된 시스템 노드" : "클릭해서 이름 수정 · " + ID_RULE}
                value={idOf(path())}
                onInput={e => checkId(e.currentTarget, path())}
                onChange={e => commitId(e.currentTarget, path())}
                onKeyDown={e => {
                  if (e.isComposing) return;
                  if (e.key === "Enter") e.currentTarget.blur();
                  if (e.key === "Escape") { e.currentTarget.value = idOf(path()); e.currentTarget.blur(); }
                }}/>
            </div>
          </Show>
          <span class={css.grow}/>
        </Show>
        <button type="button" class={css.danger} disabled={!w.edge && !w.state.session.selected.some(deletable)}
          aria-label={removeLabel()} data-tip={removeLabel()} onClick={() => w.remove()}>
          <Trash aria-hidden="true"/>
        </button>
        <button type="button" class={css.collapse} aria-label="속성 패널 접기" data-tip="속성 패널 접기" onClick={props.collapse}>
          <ChevronDown aria-hidden="true"/>
        </button>
      </div>
      <Show when={w.edge || single() && !system()}>
        <Show when={w.edge} fallback={
          <>
            <Show when={w.node?.kind === "Role"}>
              <div class={css.section}>
                <MessageSettings owner={path()}/>
                <ExecutionField owner={path()}/>
                <PropertyField kind="thinking" owner={path()}/>
                <div class={css.property}>
                  <span class={css.propertyName}>
                    <span class={css.titleLine}><b>워커 간 왕복 한도</b></span>
                    <small>같은 역할끼리</small>
                  </span>
                  <NumberStepper
                    label="워커 간 왕복 한도"
                    value={peerRoundTrips()}
                    min={1}
                    max={MAX_ROUND_TRIPS}
                    fallback={ROUND_TRIPS}
                    unit="회"
                    save={turns => w.roundTrips({ node: path() }, turns)}
                  />
                </div>
                <div class={css.property}>
                  <span class={css.propertyName}>
                    <span class={css.titleLine}>
                      <b>작업 완료 알림</b>
                      <button type="button" class={css.inlineStatus}
                        onClick={() => w.setting(path(), "notifyDone", !notifyDone())}>
                        {notifyDone() ? "On" : "Off"}
                      </button>
                    </span>
                  </span>
                  <MatrixToggle
                    label="작업 완료 알림"
                    checked={notifyDone()}
                    toggle={on => w.setting(path(), "notifyDone", on)}
                  />
                </div>
              </div>
            </Show>
            <Show when={w.node?.kind === "Role"}><PluginDocs role={path()}/></Show>
            <Show when={w.node?.kind === "Command"}><CommandDocs/></Show>
          </>
        }>
          <Routing />
        </Show>
      </Show>
    </>
  );
}
