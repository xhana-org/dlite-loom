import Trash from "@lucide/solid/icons/trash";
import { checkId, commitId, ID_RULE } from "../state/idInput";
import { MatrixToggle } from "../../../shared/components/MatrixToggle";
import { NumberStepper } from "../../../shared/components/NumberStepper";
import { deletable, idOf, kindLabel, sectionOf } from "../state/graph";
import { NODE_KINDS } from "../../../shared/nodeKinds";
import { MessageSettings } from "./MessageSettings";
import { PropertyField } from "./PropertyField";
import { MAX_ROUND_TRIPS, ROUND_TRIPS } from "../state/blocks";
import { CommandDocs } from "./CommandDocs";
import { PluginDocs } from "./PluginDocs";
import { ExecutionField } from "./ExecutionField";
import { Show } from "solid-js";
import { presets } from "../../../shared/state/presets";
import { work as w } from "../state/workspaceStore";
import { Routing } from "./Routing";
import * as css from "./Inspector.css";

const MAX_PRESET_NAME = 48;

export function Inspector() {
  const count = () => w.state.session.selected.length;
  const single = () => !w.edge && count() === 1 && w.node?.path === w.state.session.selected[0];
  const path = () => w.node?.path ?? "";
  /** A node in a section is named by its id there; the entry and the lists are named by what they are. */
  const named = () => !!w.node && !!sectionOf(w.node.kind);
  const notifyDone = () => Boolean(w.settingOf(path(), "notifyDone"));
  const builder = () => Boolean(w.settingOf(path(), "builder"));
  const peerRoundTrips = () => {
    const raw = w.settingOf(path(), "peerRoundTrips");
    return typeof raw === "number" ? raw : ROUND_TRIPS;
  };
  const removeLabel = () => (w.edge ? "연결 삭제" : count() > 1 ? "선택 삭제" : "노드 삭제");
  const presetName = () => w.state.preset.name || w.presetKey();
  function checkPresetName(input: HTMLInputElement) {
    const taken = presets().presets.some(l => l.key !== w.presetKey() && l.name === input.value.trim());
    input.setCustomValidity(taken ? "이미 쓰는 이름입니다." : "");
    return !taken;
  }
  function commitPresetName(input: HTMLInputElement) {
    if (checkPresetName(input)) w.rename(input.value);
    else input.value = presetName();
  }
  return (
    <>
      <div class={[css.bar, css.heading]}>
        <Show when={w.edge}><span class={css.kindChip()}>연결</span><strong class={css.edgeTitle}>방향 연결</strong></Show>
        <Show when={!w.edge && count() === 0}>
          <span class={css.kindChip()}>프리셋</span>
          <strong class={css.edgeTitle}>{presetName()}</strong>
        </Show>
        <Show when={single() && w.node} fallback={<span class={css.grow} />}>
          <span class={css.kindChip({ tone: NODE_KINDS[w.node?.kind ?? "Role"].tone })}>{kindLabel(w.node?.kind ?? "Role")}</span>
          <Show when={named()}>
            <div class={css.nodeHeading}>
              <input class={css.title} aria-label="노드 이름" data-tip={"클릭해서 이름 수정 · " + ID_RULE}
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
      </div>
      <Show when={!w.edge && count() === 0}>
        <div class={css.section}>
          <label class={css.presetField}>
            <span class={css.presetLabel}>이름</span>
            <input class={css.presetInput} aria-label="프리셋 이름" maxlength={MAX_PRESET_NAME}
              value={presetName()}
              onInput={e => { checkPresetName(e.currentTarget); e.currentTarget.reportValidity(); }}
              onChange={e => commitPresetName(e.currentTarget)}
              onKeyDown={e => {
                if (e.isComposing) return;
                if (e.key === "Enter" && e.currentTarget.reportValidity()) e.currentTarget.blur();
                if (e.key === "Escape") { e.currentTarget.value = presetName(); e.currentTarget.setCustomValidity(""); e.currentTarget.blur(); }
              }} />
          </label>
          <label class={css.presetField}>
            <span class={css.presetLabel}>설명</span>
            <input class={css.presetInput} aria-label="프리셋 설명"
              placeholder="이 프리셋의 용도나 특징을 적어주세요"
              value={w.state.preset.description ?? ""}
              onInput={e => w.describePreset(e.currentTarget.value)}
              onKeyDown={e => { if (!e.isComposing && e.key === "Enter") e.currentTarget.blur(); }} />
          </label>
        </div>
      </Show>
      <Show when={w.edge || single()}>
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
                <div class={css.property}>
                  <span class={css.propertyName}>
                    <span class={css.titleLine}>
                      <b>익스텐션 빌더 연결</b>
                      <button type="button" class={css.inlineStatus}
                        onClick={() => w.setting(path(), "builder", !builder())}>
                        {builder() ? "On" : "Off"}
                      </button>
                    </span>
                    <small>앱 내장 빌더와 통신</small>
                  </span>
                  <MatrixToggle
                    label="익스텐션 빌더 연결"
                    checked={builder()}
                    toggle={on => w.setting(path(), "builder", on)}
                  />
                </div>
              </div>
            </Show>
            <Show when={w.node?.kind === "Plugin"}><PluginDocs/></Show>
            <Show when={w.node?.kind === "Command"}><CommandDocs/></Show>
          </>
        }>
          <Routing />
        </Show>
      </Show>
    </>
  );
}
