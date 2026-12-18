import { Dropdown } from "../../../shared/components/Dropdown";
import { SlideToggle } from "../../../shared/components/SlideToggle";
import { acceptsScript, formatExtension, formatOf, formats, type Format, kindLabel } from "../state/graph";
import { MessageSettings } from "./MessageSettings";
import { PropertyField } from "./PropertyField";
import { isCommunication, parseRoundTrips, properties, property, roundTripsField, ROUND_TRIPS, type CommunicationKind, type PropertyKind } from "../state/blocks";
import { Scripts } from "./Scripts";
import { For, Show } from "solid-js";
import { work as w } from "../state/workspaceStore";
import { Routing } from "./Routing";
import { Models } from "./Models";
import * as css from "./Inspector.css";

const p = w.state.project;
/** A role's seats notify the user when a turn ends, by the global toggle and quiet hours. */
const NOTIFY_OPTIONS = [{ value: "off", label: "끔" }, { value: "on", label: "켬" }] as const;


/** A role sets how it sends; a connection shows the same setting per direction. */
function roleSelected() {
  return w.node?.kind === "Role";
}

function Stack() {
  const items = () => (w.node?.stack ?? []).filter(i => !isCommunication(i.kind));
  function move(index:number, delta:number) {
    const stack = w.node?.stack;
    const current = items()[index], adjacent = items()[index+delta];
    if (!stack || !current || !adjacent) return;
    const from = stack.findIndex(i => i.id === current.id);
    const to = stack.findIndex(i => i.id === adjacent.id);
    if (from >= 0 && to >= 0) w.move(from,to-from);
  }
  return (
    <div class={css.section}>
      <strong>기능 스택</strong>
      <For each={items()} keyed={(i) => i.id}>
        {(item, index) => (
          <div class={css.item}>
            <div class={css.row}>
              <Show when={property(item().kind)} fallback={
                <span class={css.grow}>{item().kind === "Script" && p.scripts.find(s => s.id === item().value)?.reference
                  ? "Reference" : item().kind}</span>
              }>
                <PropertyField owner={w.node?.id ?? ""} kind={item().kind as PropertyKind}/>
              </Show>
              <button
                aria-label="위로"
                disabled={index() === 0}
                onClick={() => move(index(), -1)}
              >
                ↑
              </button>
              <button
                aria-label="아래로"
                disabled={index() + 1 === items().length}
                onClick={() => move(index(), 1)}
              >
                ↓
              </button>
              <button
                aria-label="항목 삭제"
                onClick={() => w.change(item().id)}
              >
                ×
              </button>
            </div>
            <Show
              when={item().kind === "Script"}
              fallback={
                <Show when={item().kind === "Rule"}>
                  <textarea aria-label="사용자 문장" value={item().value}
                    onInput={e => w.change(item().id,e.currentTarget.value)}/>
                </Show>
              }
            >
              <Dropdown
                aria-label="공용 파일 선택"
                onChange={(e) => w.change(item().id, e.currentTarget.value)}
              >
                <For each={p.scripts}>
                  {(s) => (
                    <option value={s.id} selected={s.id === item().value}>
                      {s.reference ? "참조" : "스크립트"} · {s.path} · {s.id}
                    </option>
                  )}
                </For>
              </Dropdown>
              <Show when={p.scripts.find(s => s.id === item().value)?.actions?.length}>
                <Dropdown aria-label="스크립트 기능" onChange={e => w.chooseAction(item().id,e.currentTarget.value)}>
                  <option value="" selected={!item().action}>파일만 참조</option>
                  <For each={p.scripts.find(s => s.id === item().value)?.actions}>
                    {a => <option value={a.id} selected={item().action === a.id}>{a.name}</option>}
                  </For>
                </Dropdown>
              </Show>
            </Show>
          </div>
        )}
      </For>
      <div class={css.row}>
        <Show when={w.node?.kind !== "Script" && w.node?.kind !== "Model"}>
        <For each={Object.keys(properties).filter(kind => !isCommunication(kind)) as Exclude<PropertyKind,CommunicationKind>[]}>{kind =>
          <Show when={kind === "Thinking"}>
            <button disabled={w.node?.stack.some(i => i.kind === kind)} onClick={() => w.append(kind)}>+ {properties[kind].label}</button>
          </Show>}
        </For>
        </Show>
        <button disabled={!p.scripts.length} onClick={() => w.append("Script")}>
          + 공용 파일
        </button>
        <Show when={w.node?.kind !== "Script" && w.node?.kind !== "Model"}><button onClick={() => w.append("Rule")}>+ Rule</button></Show>
      </div>
    </div>
  );
}
export function Inspector(props:{collapse:()=>void}) {
  const count = () => w.state.session.selected.length;
  const single = () => !w.edge && count() === 1 && w.node?.id === w.state.session.selected[0];
  return (
    <>
      <div class={[css.bar, css.heading]}>
        <strong>{w.edge ? "방향 연결" : "노드 속성"}</strong>
        <Show when={single() && w.node} fallback={<span class={css.grow} />}>
          <span class={css.muted}>{kindLabel(w.node?.kind ?? "Role")}</span>
          <div class={css.nodeHeading}>
          <input class={css.title} aria-label="노드 이름" data-tip="클릭해서 이름 수정 · 비우면 문서 첫 줄"
            value={w.node?.name.text ?? ""}
            onChange={e => w.rename(e.currentTarget.value)}
            onKeyDown={e => {
              if (e.isComposing) return;
              if (e.key === "Enter") e.currentTarget.blur();
              if (e.key === "Escape") { e.currentTarget.value = w.node?.name.text ?? ""; e.currentTarget.blur(); }
            }}/>
          <Show when={w.node?.kind !== "Model" && w.node?.kind !== "Script" && w.node?.kind !== "Docs"}>
            <span class={css.formatPicker}>
            <Dropdown data-dropdown="inline" aria-label="파일 형식"
              onChange={e => w.format(e.currentTarget.value as Format)}>
              <For each={formats}>{format =>
                <option value={format} selected={formatOf(w.node?.path ?? "") === format}>{formatExtension(format)}</option>}
              </For>
            </Dropdown>
            </span>
          </Show>
          </div>
          <span class={css.grow}/>
        </Show>
        <button
          class={css.danger}
          disabled={!w.edge && !count()}
          onClick={() => w.remove()}
        >
          {w.edge ? "연결 삭제" : count() > 1 ? "선택 삭제" : "노드 삭제"}
        </button>
        <button class={css.collapse} aria-label="속성 패널 접기" onClick={props.collapse}>−</button>
      </div>
      <Show when={w.edge || single()}>
        <Show
          when={w.edge}
          fallback={
            <>
              <Show when={roleSelected() || w.node?.kind === "Agent"}>
              <div class={css.section}>
                <Show when={roleSelected()}>
                  <MessageSettings owner={w.node?.id ?? ""}/>
                  <PropertyField field={roundTripsField} hint="같은 역할끼리" value={String(w.node?.peerRoundTrips ?? ROUND_TRIPS)}
                    onChange={text => { const turns = parseRoundTrips(text); if (turns && w.node) w.roundTrips({ node: w.node.id }, turns); }}/>
                  <label>작업 완료 알림
                    <SlideToggle label="작업 완료 알림" options={NOTIFY_OPTIONS} value={w.node?.notifyDone ? "on" : "off"}
                      pick={value => w.notifyDone(value === "on")}/>
                  </label>
                </Show>
                <Show when={w.node?.kind === "Agent"}>
                  <label>모델
                    <Dropdown onChange={e => w.patch({model:e.currentTarget.value})}>
                      <For each={p.catalog?.flatMap(provider => provider.models.map(model => model.name))}>
                        {model => <option selected={model === w.node?.model}>{model}</option>}
                      </For>
                    </Dropdown>
                  </label>
                </Show>
              </div>
              </Show>
              <Show when={w.node?.kind === "Model"}><Models /></Show>
              <Show when={w.node?.kind !== "Docs"}><Stack/></Show>
            </>
          }
        >
          <Routing />
        </Show>
      </Show>
      <Show when={single() && acceptsScript(w.state.rules,w.node?.kind)}><Scripts/></Show>
    </>
  );
}
