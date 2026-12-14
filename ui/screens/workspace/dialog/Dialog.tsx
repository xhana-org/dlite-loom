import { shouldReduceMotion } from "../state/settings";
import { Dropdown } from "../../../shared/components/Dropdown";
import { SlideToggle } from "../../../shared/components/SlideToggle";
import { createEffect, createMemo, createSignal, For, onSettled, Show, untrack, type Accessor } from "solid-js";
import { closeDialog, openedDialog, type ChoiceField, type CountField, type DialogButton, type DialogItem, type DialogSection, type MeterField, type NoteField, type OpenDialog, type PictureField, type SelectField, type TextField } from "../interactions/dialog";
import { parseCount } from "../interactions/dialogs";
import * as css from "./Dialog.css";

// 화면에 하나만 마운트되는 다이얼로그 껍데기 — 무엇을 띄울지는 interactions/dialogs가 정하고,
// 여기는 그리기·모달·닫기·목차 이동과 숫자 칸의 입력 상태만 한다.

export function Dialog() {
  return <Show when={openedDialog()} keyed>{open => <Panel open={open}/>}</Show>;
}

const number = (n:number) => n.toLocaleString("ko-KR");
/** 같은 id의 칸은 값이 바뀌어도 제자리에서 고친다 — 입력 중인 칸이 다시 만들어지지 않게. */
const itemKey = (item:DialogItem) => `${item.kind}:${item.id}`;

function Panel(props:{open:OpenDialog}) {
  let panel:HTMLDialogElement|undefined;
  let list:HTMLDivElement|undefined;
  const view = createMemo(() => props.open.view());
  const [shown,setShown] = createSignal("");
  const heading = `dialog-${props.open.id}`;
  onSettled(()=>{
    const element = panel;
    if(!element)return;
    const cancel = (event:Event) => { event.preventDefault(); closeDialog(props.open.id); };
    element.addEventListener("cancel",cancel);
    element.showModal();
    return ()=>{ element.removeEventListener("cancel",cancel); element.close(); };
  });
  function jump(id:string) {
    setShown(()=>id);
    list?.querySelector(`[data-section="${CSS.escape(id)}"]`)?.scrollIntoView({block:"start",behavior:shouldReduceMotion()?"instant":"smooth"});
  }
  const navigable = () => view().nav && view().size==="wide";
  return (
    <dialog class={view().size==="wide"?css.wide:css.narrow} aria-labelledby={heading} ref={panel}>
      <div class={css.header}>
        <strong id={heading}>{view().title}</strong>
        <Show when={view().status}>{status=><span class={css.danger} role="status">{status()}</span>}</Show>
        <Items items={view().header}/>
      </div>
      <div class={css.body}>
        <Show when={navigable()}>
          <nav class={css.nav} aria-label={`${view().title} 분류`}>
            <For each={view().sections} keyed={section=>section.id}>{section=>(
              <button aria-current={(shown()||view().sections[0]?.id)===section().id?"true":"false"}
                onClick={()=>jump(section().id)}>{section().title}</button>
            )}</For>
          </nav>
        </Show>
        <div class={css.sections} ref={list}>
          <Items items={view().banner}/>
          <For each={view().sections} keyed={section=>section.id}
            fallback={<Show when={view().empty}>{empty=><p class={css.muted}>{empty()}</p>}</Show>}>
            {section=><Section section={section}/>}
          </For>
        </div>
      </div>
      <Show when={view().footer.length}>
        <div class={css.footer}><Items items={view().footer}/></div>
      </Show>
    </dialog>
  );
}

function Section(props:{section:Accessor<DialogSection>}) {
  return (
    <section class={css.section} data-section={props.section().id} aria-label={props.section().title}>
      <div class={css.sectionHead}>
        <h3>{props.section().title}</h3>
        <Show when={props.section().aside}>{aside=><span class={css.muted}>{aside()}</span>}</Show>
        <Items items={props.section().actions ?? []}/>
      </div>
      <Show when={props.section().items.length}
        fallback={<Show when={props.section().empty}>{empty=><p class={css.muted}>{empty()}</p>}</Show>}>
        <Items items={props.section().items}/>
      </Show>
    </section>
  );
}

function Items(props:{items:DialogItem[]}) {
  return <For each={props.items} keyed={itemKey}>{item=><Item item={item}/>}</For>;
}

/** 칸 하나. 종류는 열쇠(itemKey)에 들어 있어 한 자리에서 바뀌지 않는다. */
function Item(props:{item:Accessor<DialogItem>}) {
  const kind = untrack(()=>props.item().kind);
  const as = <T extends DialogItem>() => props.item as Accessor<T>;
  switch(kind){
    case "button": return <Button item={as<DialogButton>()}/>;
    case "choice": return <Choice item={as<ChoiceField>()}/>;
    case "select": return <Select item={as<SelectField>()}/>;
    case "count": return <Count item={as<CountField>()}/>;
    case "text": return <Text item={as<TextField>()}/>;
    case "note": return <Note item={as<NoteField>()}/>;
    case "meter": return <Meter item={as<MeterField>()}/>;
    case "picture": return <Picture item={as<PictureField>()}/>;
  }
}

function Button(props:{item:Accessor<DialogButton>}) {
  return (
    <button class={props.item().primary?css.primary:undefined} disabled={props.item().disabled} data-tip={props.item().title}
      aria-pressed={props.item().pressed===undefined?undefined:props.item().pressed?"true":"false"}
      onClick={()=>props.item().run()}>{props.item().label}</button>
  );
}

/** 이름·설명이 왼쪽, 고르는 것이 오른쪽에 서는 한 줄. */
function Labeled(props:{id:string; label:string; hint?:string; children:any}) {
  return (
    <div class={css.row}>
      <div class={css.text} id={`field-${props.id}`}>
        <b>{props.label}</b>
        <Show when={props.hint}>{hint=><span>{hint()}</span>}</Show>
      </div>
      {props.children}
    </div>
  );
}

function Choice(props:{item:Accessor<ChoiceField>}) {
  return (
    <Labeled id={props.item().id} label={props.item().label} hint={props.item().hint}>
      <SlideToggle label={props.item().label} options={props.item().options}
        value={props.item().value} pick={value=>props.item().pick(value)}/>
    </Labeled>
  );
}

function Select(props:{item:Accessor<SelectField>}) {
  const picked = () => props.item().options.find(option=>option.value===props.item().value);
  return (
    <Labeled id={props.item().id} label={props.item().label} hint={picked()?.hint ?? props.item().hint}>
      <Dropdown class={css.select} aria-labelledby={`field-${props.item().id}`} disabled={props.item().disabled}
        value={props.item().value} onChange={e=>props.item().pick(e.currentTarget.value)}>
        <For each={props.item().options} keyed={option=>option.value}>{option=>
          <option value={option().value} selected={option().value===props.item().value}>{option().label}</option>}
        </For>
      </Dropdown>
    </Labeled>
  );
}

function Count(props:{item:Accessor<CountField>}) {
  const [wrong,setWrong] = createSignal(false);
  function commit(input:HTMLInputElement) {
    const field = props.item();
    const next = parseCount(input.value,field);
    if(next===null){ setWrong(()=>true); input.value = String(field.value); return; }
    setWrong(()=>false);
    input.value = String(next);
    if(next!==field.value)field.save(next);
  }
  return (
    <Labeled id={props.item().id} label={props.item().label} hint={props.item().hint}>
      <div class={css.stack}>
        <div class={css.numericInputRow}>
          <input aria-labelledby={`field-${props.item().id}`} inputmode="numeric" value={String(props.item().value)}
            onBlur={e=>commit(e.currentTarget)}
            onKeyDown={e=>{
              if(e.key==="Enter" && !e.isComposing)commit(e.currentTarget);
              if(e.key==="Escape"){ e.stopPropagation(); e.currentTarget.value = String(props.item().value); setWrong(()=>false); }
            }}/>
          <Show when={props.item().unit}>{unit=><span class={css.muted}>{unit()}</span>}</Show>
          <button disabled={props.item().value===props.item().fallback} data-tip={`기본값 ${number(props.item().fallback)}`}
            onClick={()=>{ setWrong(()=>false); props.item().save(props.item().fallback); }}>기본값</button>
        </div>
        <span class={wrong()?css.danger:css.muted}>{number(props.item().min)}~{number(props.item().max)} 사이 정수</span>
      </div>
    </Labeled>
  );
}

function Text(props:{item:Accessor<TextField>}) {
  function commit(input:HTMLInputElement) {
    if(input.value.trim()!==props.item().value)props.item().save(input.value.trim());
  }
  return (
    <Labeled id={props.item().id} label={props.item().label} hint={props.item().hint}>
      <input class={css.textInput} aria-labelledby={`field-${props.item().id}`} value={props.item().value}
        placeholder={props.item().placeholder} spellcheck={false} autocomplete="off"
        onBlur={e=>commit(e.currentTarget)}
        onKeyDown={e=>{
          if(e.key==="Enter" && !e.isComposing)commit(e.currentTarget);
          if(e.key==="Escape"){ e.stopPropagation(); e.currentTarget.value = props.item().value; }
        }}/>
    </Labeled>
  );
}

function Note(props:{item:Accessor<NoteField>}) {
  const tone = () => ({warn:css.warn, danger:css.danger, muted:css.muted})[props.item().tone ?? "muted"];
  return (
    <Show when={props.item().label} fallback={<p class={tone()}>{props.item().text}</p>}>{label=>(
      <Labeled id={props.item().id} label={label()} hint={props.item().hint}>
        <span class={tone()}>{props.item().text}</span>
      </Labeled>
    )}</Show>
  );
}

function Meter(props:{item:Accessor<MeterField>}) {
  let fill!: HTMLDivElement;
  createEffect(() => props.item().percent, percent => {
    fill.style.setProperty("--meter-percent", String(percent));
  });
  const level = () => css.level[props.item().level];
  return (
    <div class={css.meter}>
      <span>{props.item().label}</span>
      <div class={css.track}><div class={`${css.fill} ${level()}`} ref={fill}/></div>
      <span class={level()}>{props.item().percent}%</span>
      <Show when={props.item().aside}>{aside=><span class={css.meterAside}>{aside()}</span>}</Show>
    </div>
  );
}

function Picture(props:{item:Accessor<PictureField>}) {
  return <img class={css.picture} src={props.item().src} alt={props.item().alt}/>;
}
