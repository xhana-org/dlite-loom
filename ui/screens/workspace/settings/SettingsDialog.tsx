import { createSignal, For, onSettled, Show } from "solid-js";
import type { CountRule, SettingKey, SettingRule } from "../../../services/settings";
import { native } from "../../../services/external";
import { changeSetting, setting, settingsView } from "../state/settings";
import { GROUPS, parseCount, type Row } from "./catalog";
import * as css from "./Settings.css";

const PROBLEMS = {
  FORMAT:"settings.json 형식이 깨져 있어 기본값을 보여줘요. 하나라도 바꾸면 새 파일로 저장해요.",
  READ:"settings.json을 읽지 못해 기본값을 보여줘요. 하나라도 바꾸면 새로 저장해요.",
} as const;

const number = (n:number) => n.toLocaleString("ko-KR");
const ruleOf = (key:SettingKey):SettingRule|undefined => settingsView().keys.find(rule=>rule.key===key);

export function SettingsDialog(props:{close:()=>void}) {
  let panel:HTMLDialogElement|undefined;
  let list:HTMLDivElement|undefined;
  const [shown,setShown] = createSignal(GROUPS[0]?.id ?? "");
  const [failure,setFailure] = createSignal("");
  onSettled(()=>{
    const element = panel;
    if(!element)return;
    const cancel = (event:Event) => { event.preventDefault(); props.close(); };
    element.addEventListener("cancel",cancel);
    element.showModal();
    return ()=>{ element.removeEventListener("cancel",cancel); element.close(); };
  });
  function jump(id:string) {
    setShown(()=>id);
    list?.querySelector(`[data-group="${id}"]`)?.scrollIntoView({block:"start",behavior:"smooth"});
  }
  function save(key:SettingKey, value:number|boolean) {
    setFailure(()=>"");
    changeSetting(key,value as never).catch(()=>setFailure(()=>"저장하지 못했어요. 잠시 뒤 다시 해 주세요."));
  }
  return (
    <dialog class={css.dialog} aria-labelledby="settings-heading" ref={panel}>
      <div class={css.header}>
        <strong id="settings-heading">설정</strong>
        <Show when={failure()}><span class={css.error} role="status">{failure()}</span></Show>
        <button onClick={()=>props.close()}>닫기</button>
      </div>
      <div class={css.body}>
        <nav class={css.nav} aria-label="설정 분류">
          <For each={GROUPS}>{group=>(
            <button aria-current={shown()===group.id?"true":"false"} onClick={()=>jump(group.id)}>{group.title}</button>
          )}</For>
        </nav>
        <div class={css.sections} ref={list}>
          <Show when={settingsView().problem}>{problem=><p class={css.problem}>{PROBLEMS[problem()]}</p>}</Show>
          <For each={GROUPS}>{group=>(
            <section class={css.section} data-group={group.id} aria-label={group.title}>
              <h3>{group.title}</h3>
              <For each={group.rows}>{row=><Field row={row} save={save}/>}</For>
            </section>
          )}</For>
        </div>
      </div>
    </dialog>
  );
}

function Field(props:{row:Row; save:(key:SettingKey, value:number|boolean)=>void}) {
  const rule = () => ruleOf(props.row.key);
  return (
    <div class={css.row}>
      <div class={css.text} id={`setting-${props.row.key}`}>
        <b>{props.row.label}</b>
        <span>{props.row.hint}</span>
      </div>
      <Show when={rule()} fallback={<span class={css.note}>{native?"불러오는 중…":"앱에서 열면 바꿀 수 있어요"}</span>}>{current=>
        current().kind==="count"
          ? <Count row={props.row} rule={current() as CountRule} save={value=>props.save(props.row.key,value)}/>
          : <Toggle row={props.row} save={value=>props.save(props.row.key,value)}/>
      }</Show>
    </div>
  );
}

function Count(props:{row:Row; rule:CountRule; save:(value:number)=>void}) {
  const [wrong,setWrong] = createSignal(false);
  const value = () => setting(props.row.key) as number;
  function commit(input:HTMLInputElement) {
    const next = parseCount(input.value,props.rule);
    if(next===null){ setWrong(()=>true); input.value = String(value()); return; }
    setWrong(()=>false);
    input.value = String(next);
    if(next!==value())props.save(next);
  }
  return (
    <div class={css.control} style={{"flex-direction":"column","align-items":"flex-end"}}>
      <div class={css.control}>
        <input aria-labelledby={`setting-${props.row.key}`} inputmode="numeric" value={String(value())}
          onBlur={e=>commit(e.currentTarget)}
          onKeyDown={e=>{
            if(e.key==="Enter" && !e.isComposing)commit(e.currentTarget);
            if(e.key==="Escape"){ e.stopPropagation(); e.currentTarget.value = String(value()); setWrong(()=>false); }
          }}/>
        <span class={css.note}>{props.row.unit}</span>
        <button disabled={value()===props.rule.default} title={`기본값 ${number(props.rule.default)}`}
          onClick={()=>{ setWrong(()=>false); props.save(props.rule.default); }}>기본값</button>
      </div>
      <span class={wrong()?css.error:css.note}>{number(props.rule.min)}~{number(props.rule.max)} 사이 정수</span>
    </div>
  );
}

function Toggle(props:{row:Row; save:(value:boolean)=>void}) {
  const on = () => setting(props.row.key) as boolean;
  const [off,yes] = props.row.choices ?? ["끔","켬"];
  return (
    <div class={css.segment} role="group" aria-labelledby={`setting-${props.row.key}`}>
      <button aria-pressed={!on()?"true":"false"} onClick={()=>props.save(false)}>{off}</button>
      <button aria-pressed={on()?"true":"false"} onClick={()=>props.save(true)}>{yes}</button>
    </div>
  );
}
