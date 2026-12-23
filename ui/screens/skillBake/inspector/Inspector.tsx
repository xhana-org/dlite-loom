import { checkId, commitId, ID_RULE } from "../state/idInput";
import { SlideToggle } from "../../../shared/components/SlideToggle";
import { deletable, idOf, kindLabel, sectionOf } from "../state/graph";
import { isSystemNode } from "../../../shared/state/systemNodes";
import { MessageSettings } from "./MessageSettings";
import { PropertyField } from "./PropertyField";
import { parseRoundTrips, properties, roundTripsField, ROUND_TRIPS } from "../state/blocks";
import { CommandDocs } from "./CommandDocs";
import { For, Show } from "solid-js";
import { work as w } from "../state/workspaceStore";
import { Routing } from "./Routing";
import * as css from "./Inspector.css";

/** A role's seats notify the user when a turn ends, by the global toggle and quiet hours. */
const NOTIFY_OPTIONS = [{ value: "off", label: "끔" }, { value: "on", label: "켬" }] as const;

/** A node's own instructions: the language it thinks in, and its rules, in order. */
function Instructions(props: { path: string }) {
  const rules = () => (w.settingOf(props.path, "rules") as string[] | undefined) ?? [];
  const thinking = () => w.settingOf(props.path, "thinking") !== undefined;
  const put = (next: string[]) => w.setting(props.path, "rules", next);
  function move(index: number, delta: number) {
    const next = [...rules()];
    const [rule] = next.splice(index, 1);
    next.splice(index + delta, 0, rule!);
    put(next);
  }
  return (
    <div class={css.section}>
      <strong>지시 사항</strong>
      <Show when={thinking()}>
        <div class={css.row}>
          <PropertyField owner={props.path} kind="thinking"/>
          <button aria-label="항목 삭제" onClick={() => w.setting(props.path, "thinking", undefined)}>×</button>
        </div>
      </Show>
      <For each={rules()} keyed={false}>
        {(rule, index) => (
          <div class={css.item}>
            <div class={css.row}>
              <span class={css.grow}>Rule</span>
              <button aria-label="위로" disabled={index === 0} onClick={() => move(index, -1)}>↑</button>
              <button aria-label="아래로" disabled={index + 1 === rules().length} onClick={() => move(index, 1)}>↓</button>
              <button aria-label="항목 삭제" onClick={() => put(rules().filter((_, i) => i !== index))}>×</button>
            </div>
            <textarea aria-label="사용자 문장" value={rule()}
              onInput={e => put(rules().map((r, i) => i === index ? e.currentTarget.value : r))}/>
          </div>
        )}
      </For>
      <div class={css.row}>
        <button disabled={thinking()} onClick={() => w.setting(props.path, "thinking", properties.thinking.options[0])}>+ {properties.thinking.label}</button>
        <button onClick={() => put([...rules(), ""])}>+ Rule</button>
      </div>
    </div>
  );
}

export function Inspector(props:{collapse:()=>void}) {
  const count = () => w.state.session.selected.length;
  const single = () => !w.edge && count() === 1 && w.node?.path === w.state.session.selected[0];
  const path = () => w.node?.path ?? "";
  /** A node in a section is named by its id there; the entry and a role's own lists are named by where they are. */
  const named = () => !!w.node && !!sectionOf(w.node.kind) && w.node.kind !== "CommandDoc";
  /** Its folder names a plugin and says what it does. */
  const plugin = () => w.node?.kind === "Plugin";
  /** Built into the app: shown, never edited. */
  const system = () => isSystemNode(path());
  const lists = () => w.node?.kind === "Command" || w.node?.kind === "Model";
  return (
    <>
      <div class={[css.bar, css.heading]}>
        <Show when={w.edge}><strong>방향 연결</strong></Show>
        <Show when={single() && w.node} fallback={<span class={css.grow} />}>
          <span class={css.muted}>{kindLabel(w.node?.kind ?? "Role")}</span>
          <Show when={named()}>
          <div class={css.nodeHeading}>
          <input class={css.title} aria-label="노드 이름" readonly={plugin() || system()} data-tip={system() ? "앱에 내장된 시스템 노드" : plugin() ? "플러그인 폴더 이름" : "클릭해서 이름 수정 · " + ID_RULE}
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
        <button class={css.danger} disabled={!w.edge && !w.state.session.selected.some(deletable)} onClick={() => w.remove()}>
          {w.edge ? "연결 삭제" : count() > 1 ? "선택 삭제" : "노드 삭제"}
        </button>
        <button class={css.collapse} aria-label="속성 패널 접기" onClick={props.collapse}>−</button>
      </div>
      <Show when={w.edge || single() && !system()}>
        <Show when={w.edge} fallback={
          <>
            <Show when={w.node?.kind === "Role"}>
              <div class={css.section}>
                <MessageSettings owner={path()}/>
                <PropertyField field={roundTripsField} hint="같은 역할끼리" value={String(w.settingOf(path(), "peerRoundTrips") ?? ROUND_TRIPS)}
                  onChange={text => { const turns = parseRoundTrips(text); if (turns) w.roundTrips({ node: path() }, turns); }}/>
                <label>작업 완료 알림
                  <SlideToggle label="작업 완료 알림" options={NOTIFY_OPTIONS} value={w.settingOf(path(), "notifyDone") ? "on" : "off"}
                    pick={value => w.setting(path(), "notifyDone", value === "on")}/>
                </label>
              </div>
            </Show>
            <Show when={w.node?.kind === "Command"}><CommandDocs/></Show>
            <Show when={!lists() && !plugin()}><Instructions path={path()}/></Show>
          </>
        }>
          <Routing />
        </Show>
      </Show>
    </>
  );
}
