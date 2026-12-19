import { shouldReduceMotion } from "../state/settings";
import ChevronLeft from "@lucide/solid/icons/chevron-left";
import ChevronRight from "@lucide/solid/icons/chevron-right";
import Bell from "@lucide/solid/icons/bell";
import Bot from "@lucide/solid/icons/bot";
import ChartColumn from "@lucide/solid/icons/chart-column";
import Clock from "@lucide/solid/icons/clock";
import GripVertical from "@lucide/solid/icons/grip-vertical";
import RotateCw from "@lucide/solid/icons/rotate-cw";
import Settings from "@lucide/solid/icons/settings";
import X from "@lucide/solid/icons/x";
import Gauge from "@lucide/solid/icons/gauge";
import MessagesSquare from "@lucide/solid/icons/messages-square";
import Smartphone from "@lucide/solid/icons/smartphone";
import SquareTerminal from "@lucide/solid/icons/square-terminal";
import Type from "@lucide/solid/icons/type";
import Network from "@lucide/solid/icons/network";
import Zap from "@lucide/solid/icons/zap";
import { responsive } from "../tokens/responsive";
import { Dropdown } from "./Dropdown";
import { ProviderIcon } from "./ProviderIcon";
import { SlideToggle } from "./SlideToggle";
import { WheelPicker } from "./WheelPicker";
import { createEffect, createMemo, createSignal, For, onSettled, Show, untrack, type Accessor, type Component } from "solid-js";
import { closeDialog, openedDialog, type ChoiceField, type CountField, type DialogButton, type DialogIcon, type DialogItem, type DialogSection, type MeterField, type NoteField, type OpenDialog, type PictureField, type SelectField, type TextField, type TimeField } from "../interactions/dialog";
import { parseCount } from "../interactions/dialogs";
import { moveId } from "../quotaFormat";
import * as css from "./Dialog.css";

// 화면에 하나만 마운트되는 다이얼로그 껍데기 — 무엇을 띄울지는 interactions/dialogs가 정하고,
// 여기는 그리기·모달·닫기·목차 이동과 숫자 칸의 입력 상태만 한다.

export function Dialog() {
  return <Show when={openedDialog()} keyed>{open => <Panel open={open}/>}</Show>;
}

const ICONS: Record<DialogIcon, Component<{"aria-hidden"?:"true"}>> = {
  settings: Settings, close: X, refresh: RotateCw, chart: ChartColumn, "text-size": Type, chat: MessagesSquare, usage: Gauge, terminal: SquareTerminal, mobile: Smartphone, notify: Bell, agent: Bot,
  tailnet: Network, direct: Zap,
};
/** 섹션 그림(없으면 아무것도). */
function SectionIcon(props:{icon?:DialogIcon}) {
  return <Show when={props.icon}>{icon=>{ const Icon = ICONS[icon()]; return <span class={css.sectionIcon}><Icon aria-hidden="true"/></span>; }}</Show>;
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
  // 목차가 있는 넓은 창은 섹션 하나씩 넘겨 본다. 좁은 화면에서는 목차 → 섹션 두 단계로 들어간다.
  const media = window.matchMedia(responsive.compact);
  const [compact,setCompact] = createSignal(media.matches);
  onSettled(()=>{
    const resize = () => setCompact(()=>media.matches);
    media.addEventListener("change",resize);
    return ()=>media.removeEventListener("change",resize);
  });
  /** 좁은 화면의 넓은 창은 아래에서 올라오는 시트 — 끌어내리거나 바깥을 눌러 닫는다. */
  const sheet = () => compact() && view().size==="wide";
  let leaving = false;
  /** 시트는 내려가는 모습을 보인 뒤 닫는다. */
  function dismiss() {
    const element = panel;
    if(!element || !sheet() || shouldReduceMotion()){ closeDialog(props.open.id); return; }
    if(leaving)return;
    leaving = true;
    element.dataset.leaving = "";
    element.style.removeProperty("--sheet-pull");
    const done = () => closeDialog(props.open.id);
    element.addEventListener("transitionend",done,{once:true});
    setTimeout(done,400);
  }
  onSettled(()=>{
    const element = panel;
    if(!element)return;
    const cancel = (event:Event) => { event.preventDefault(); dismiss(); };
    const outside = (event:MouseEvent) => { if(event.target===element && sheet())dismiss(); };
    const stopPull = pullDown(element, sheet, dismiss);
    element.addEventListener("cancel",cancel);
    element.addEventListener("click",outside);
    element.showModal();
    return ()=>{ stopPull(); element.removeEventListener("cancel",cancel); element.removeEventListener("click",outside); element.close(); };
  });
  const navigable = () => view().nav && view().size==="wide";
  /** 지금 보이는 섹션 — 고른 것이 사라졌으면 넓은 화면은 첫 섹션, 좁은 화면은 목차(null). */
  const current = () => {
    const sections = view().sections;
    const picked = sections.find(section=>section.id===shown());
    return picked ?? (compact() ? null : sections[0] ?? null);
  };
  const onList = () => navigable() && compact() && !current();
  function open(id:string) {
    setShown(()=>id);
    if(list)list.scrollTop = 0;
  }
  const visible = () => {
    if(!navigable())return view().sections;
    const section = current();
    return section ? [section] : [];
  };
  const [dragging, setDragging] = createSignal<string | null>(null);
  let dragCleanup: (() => void) | undefined;
  onSettled(() => () => dragCleanup?.());
  function beginReorder(sectionId: string, event: PointerEvent) {
    const reorder = view().reorderSections;
    if (!reorder || !list || visible().length < 2) return;
    if (event.pointerType === "mouse" && event.button !== 0) return;
    if ((event.target as Element | null)?.closest("button")) return;
    dragCleanup?.();
    const container = list;
    const pointerId = event.pointerId;
    const isTouch = event.pointerType === "touch";
    const startX = event.clientX;
    const startY = event.clientY;
    let active = false;
    let pressTimer: number | undefined;
    let dragStartY = startY;
    let startScrollTop = container.scrollTop;
    let nodes: HTMLElement[] = [];
    let ids: string[] = [];
    let rects: DOMRect[] = [];
    let fromIndex = -1;
    let targetIndex = -1;
    let shift = 0;

    const clearStyles = () => {
      for (const node of nodes) {
        node.style.removeProperty("--drag-y");
        node.style.removeProperty("--shift-y");
      }
    };

    const activate = (clientY: number) => {
      if (active) return;
      nodes = [...container.querySelectorAll<HTMLElement>(":scope > section[data-section]")];
      ids = nodes.map(n => n.dataset.section ?? "");
      fromIndex = ids.indexOf(sectionId);
      if (fromIndex < 0 || nodes.length < 2) { stop(false); return; }
      rects = nodes.map(n => n.getBoundingClientRect());
      const gap = Math.max(0, rects[1]!.top - rects[0]!.bottom);
      shift = rects[fromIndex]!.height + gap;
      targetIndex = fromIndex;
      dragStartY = clientY;
      startScrollTop = container.scrollTop;
      active = true;
      container.dataset.reordering = "";
      window.getSelection()?.removeAllRanges();
      setDragging(() => sectionId);
      if (isTouch) navigator.vibrate?.(10);
    };

    const updateDrag = (clientY: number) => {
      const dy = (clientY - dragStartY) + (container.scrollTop - startScrollTop);
      nodes[fromIndex]!.style.setProperty("--drag-y", `${dy}px`);
      const dragRect = rects[fromIndex]!;
      const dragCenterY = dragRect.top + dragRect.height / 2 + dy;
      let nextTarget = 0;
      for (let i = 0; i < rects.length; i++) {
        if (i === fromIndex) continue;
        const mid = rects[i]!.top + rects[i]!.height / 2;
        if (dragCenterY > mid) nextTarget++;
      }
      if (nextTarget !== targetIndex) {
        targetIndex = nextTarget;
        for (let i = 0; i < nodes.length; i++) {
          if (i === fromIndex) continue;
          let offset = 0;
          if (fromIndex < targetIndex && i > fromIndex && i <= targetIndex) offset = -shift;
          else if (targetIndex < fromIndex && i >= targetIndex && i < fromIndex) offset = shift;
          if (offset === 0) nodes[i]!.style.removeProperty("--shift-y");
          else nodes[i]!.style.setProperty("--shift-y", `${offset}px`);
        }
      }
    };

    const stop = (commit: boolean) => {
      if (pressTimer !== undefined) { clearTimeout(pressTimer); pressTimer = undefined; }
      window.removeEventListener("pointermove", onMove);
      window.removeEventListener("pointerup", onUp);
      window.removeEventListener("pointercancel", onCancel);
      window.removeEventListener("touchmove", onTouchMove);
      window.removeEventListener("selectstart", onSelect);
      const shouldMove = commit && active && fromIndex >= 0 && targetIndex >= 0 && targetIndex !== fromIndex;
      const nextOrder = shouldMove ? moveId(ids, sectionId, targetIndex) : null;
      delete container.dataset.reordering;
      clearStyles();
      setDragging(() => null);
      dragCleanup = undefined;
      if (nextOrder) reorder(nextOrder);
    };

    const onMove = (ev: PointerEvent) => {
      if (ev.pointerId !== pointerId) return;
      if (!active) {
        const dist = Math.hypot(ev.clientX - startX, ev.clientY - startY);
        if (isTouch) { if (dist > 8) stop(false); return; }
        if (dist < 4) return;
        activate(ev.clientY);
      }
      ev.preventDefault();
      updateDrag(ev.clientY);
    };
    const onTouchMove = (ev: TouchEvent) => {
      if (active) ev.preventDefault();
    };
    const onSelect = (ev: Event) => {
      ev.preventDefault();
    };
    const onUp = (ev: PointerEvent) => {
      if (ev.pointerId !== pointerId) return;
      stop(true);
    };
    const onCancel = (ev: PointerEvent) => {
      if (ev.pointerId !== pointerId) return;
      stop(false);
    };
    dragCleanup = () => stop(false);
    if (isTouch) pressTimer = window.setTimeout(() => activate(startY), 250);
    window.addEventListener("pointermove", onMove);
    window.addEventListener("pointerup", onUp);
    window.addEventListener("pointercancel", onCancel);
    window.addEventListener("touchmove", onTouchMove, { passive: false });
    window.addEventListener("selectstart", onSelect);
  }
  const meterLabels = () =>
    visible()
      .flatMap(s => s.items.filter((i): i is MeterField => i.kind === "meter").map(i => `${i.label}\u0001${i.aside ?? ""}`))
      .join("\0");
  createEffect(meterLabels, () => {
    const container = list;
    if (!container) return;
    const frame = requestAnimationFrame(() => {
      let max = 0;
      for (const el of container.querySelectorAll<HTMLElement>("[data-meter-label-text]")) {
        const w = el.getBoundingClientRect().width;
        if (w > max) max = w;
      }
      if (max > 0) container.style.setProperty("--meter-label-width", `clamp(7em, ${Math.ceil(max)}px, 45%)`);
      else container.style.removeProperty("--meter-label-width");
    });
    return () => cancelAnimationFrame(frame);
  });
  return (
    <dialog class={view().size==="wide"?css.wide:css.narrow} data-paged={navigable()?"":undefined} aria-labelledby={heading} ref={panel}>
      <div class={css.grabber} aria-hidden="true"/>
      <div class={css.header}>
        <Show when={navigable() && compact() && current()}>
          <button class={css.back} aria-label={`${view().title} 목록`} onClick={()=>open("")}><ChevronLeft/></button>
        </Show>
        <Show when={!(navigable() && compact() && current()) && view().icon}>{icon=>{ const Icon = ICONS[icon()]; return <span class={css.titleIcon}><Icon aria-hidden="true"/></span>; }}</Show>
        <strong id={heading}>{navigable() && compact() ? current()?.title ?? view().title : view().title}</strong>
        <Show when={view().status}>{status=><span class={css.danger} role="status">{status()}</span>}</Show>
        <Items items={view().header}/>
      </div>
      <div class={css.body}>
        <Show when={navigable() && (!compact() || onList())}>
          <nav class={css.nav} data-scroll aria-label={`${view().title} 분류`}>
            <div class={css.navList}>
            <For each={view().sections} keyed={section=>section.id}>{section=>(
              <button aria-current={current()?.id===section().id?"true":"false"}
                onClick={()=>open(section().id)}>
                <SectionIcon icon={section().icon}/>
                <span class={css.navLabel}>{section().title}</span>
                <Show when={compact()}><ChevronRight aria-hidden="true"/></Show>
              </button>
            )}</For>
            </div>
          </nav>
        </Show>
        <Show when={!onList()}>
          <div class={css.sections} data-scroll ref={list}>
            <Items items={view().banner}/>
            <For each={visible()} keyed={section=>section.id}
              fallback={<Show when={view().empty}>{empty=><p class={css.muted}>{empty()}</p>}</Show>}>
              {section=>(
                <Section section={section} reorderable={Boolean(view().reorderSections) && visible().length > 1}
                  dragging={dragging() === section().id} onReorderStart={beginReorder}/>
              )}
            </For>
          </div>
        </Show>
      </div>
      <Show when={view().footer.length}>
        <div class={css.footer}><Items items={view().footer}/></div>
      </Show>
    </dialog>
  );
}

/**
 * 네이티브 시트처럼 끌어내리기: 손가락을 따라 시트가 내려오고, 충분히 내렸거나 빠르게 튕기면 닫고 아니면 제자리로.
 * 스크롤되는 칸 안에서는 그 칸이 맨 위에 있을 때 아래로 당길 때만 시트가 움직인다(위로는 평소처럼 스크롤).
 */
function pullDown(element:HTMLElement, enabled:()=>boolean, dismiss:()=>void) {
  let startX = 0, startY = 0, startAt = 0, pull = 0;
  let state:"idle"|"undecided"|"pulling"|"scrolling" = "idle";
  const begin = (event:TouchEvent) => {
    const touch = event.touches[0];
    if(!enabled() || !touch || event.touches.length>1){ state = "idle"; return; }
    startX = touch.clientX; startY = touch.clientY; startAt = event.timeStamp; pull = 0;
    state = "undecided";
  };
  const move = (event:TouchEvent) => {
    const touch = event.touches[0];
    if(state==="idle" || state==="scrolling" || !touch)return;
    const dy = touch.clientY - startY, dx = touch.clientX - startX;
    if(state==="undecided"){
      if(Math.hypot(dx,dy) < 6)return;
      const scroller = (event.target as Element|null)?.closest?.("[data-scroll]");
      const atTop = !scroller || scroller.scrollTop <= 0;
      if(dy <= 0 || Math.abs(dx) > Math.abs(dy) || !atTop){ state = "scrolling"; return; }
      state = "pulling";
      startY = touch.clientY; startAt = event.timeStamp;
      element.dataset.pulling = "";
    }
    event.preventDefault();
    pull = Math.max(0, touch.clientY - startY);
    element.style.setProperty("--sheet-pull", `${pull}px`);
  };
  const end = (event:TouchEvent) => {
    if(state!=="pulling"){ state = "idle"; return; }
    state = "idle";
    delete element.dataset.pulling;
    const speed = pull / Math.max(1, event.timeStamp - startAt);
    if(pull > element.offsetHeight * 0.3 || (pull > 40 && speed > 0.6))dismiss();
    else element.style.removeProperty("--sheet-pull");
  };
  element.addEventListener("touchstart",begin,{passive:true});
  element.addEventListener("touchmove",move,{passive:false});
  element.addEventListener("touchend",end);
  element.addEventListener("touchcancel",end);
  return () => {
    element.removeEventListener("touchstart",begin);
    element.removeEventListener("touchmove",move);
    element.removeEventListener("touchend",end);
    element.removeEventListener("touchcancel",end);
  };
}

function Section(props:{
  section:Accessor<DialogSection>;
  reorderable?:boolean;
  dragging?:boolean;
  onReorderStart?:(sectionId:string, event:PointerEvent)=>void;
}) {
  return (
    <section class={css.section} data-section={props.section().id}
      data-dragging={props.dragging?"":undefined}
      aria-label={props.section().title}>
      <div class={css.sectionHead} data-reorderable={props.reorderable?"":undefined}
        onPointerDown={e => { if (props.reorderable) props.onReorderStart?.(props.section().id, e); }}
        onContextMenu={e => { if (props.reorderable) e.preventDefault(); }}>
        <Show when={props.reorderable}>
          <span class={css.dragHandle} aria-hidden="true"><GripVertical/></span>
        </Show>
        <Show when={props.section().provider} fallback={<SectionIcon icon={props.section().icon}/>}>
          {provider => <ProviderIcon provider={provider()} name={props.section().title} class={css.providerIcon}/>}
        </Show>
        <h3>{props.section().title}</h3>
        <Show when={props.section().aside}>{aside=><span class={css.muted}>{aside()}</span>}</Show>
        <Items items={props.section().actions ?? []}/>
      </div>
      <Show when={props.section().items.length}
        fallback={<Show when={props.section().empty}>{empty=><p class={css.muted}>{empty()}</p>}</Show>}>
        <div class={css.card}><Items items={props.section().items}/></div>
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
    case "time": return <Time item={as<TimeField>()}/>;
    case "text": return <Text item={as<TextField>()}/>;
    case "note": return <Note item={as<NoteField>()}/>;
    case "meter": return <Meter item={as<MeterField>()}/>;
    case "picture": return <Picture item={as<PictureField>()}/>;
  }
}

function Button(props:{item:Accessor<DialogButton>}) {
  const icon = untrack(()=>props.item().icon);
  if(icon){
    const Icon = ICONS[icon];
    return (
      <button class={css.iconButton} disabled={props.item().disabled} aria-label={props.item().label}
        aria-pressed={props.item().pressed===undefined?undefined:props.item().pressed?"true":"false"}
        data-tone={props.item().tone}
        data-spinning={props.item().spinning?"":undefined}
        data-tip={props.item().title ?? props.item().label} onClick={()=>props.item().run()}><Icon aria-hidden="true"/></button>
    );
  }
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
  const toggle = (
    <SlideToggle label={props.item().label} options={props.item().options}
      value={props.item().value} pick={value=>props.item().pick(value)}/>
  );
  if (untrack(() => props.item().inline)) return toggle;
  return (
    <Labeled id={props.item().id} label={props.item().label} hint={props.item().hint}>
      {toggle}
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
          <input aria-labelledby={`field-${props.item().id}`} aria-invalid={wrong()?"true":undefined} inputmode="numeric" value={String(props.item().value)}
            onBlur={e=>commit(e.currentTarget)}
            onKeyDown={e=>{
              if(e.key==="Enter" && !e.isComposing)commit(e.currentTarget);
              if(e.key==="Escape"){ e.stopPropagation(); e.currentTarget.value = String(props.item().value); setWrong(()=>false); }
            }}/>
          <Show when={props.item().unit}>{unit=><span class={css.unit}>{unit()}</span>}</Show>
          <button disabled={props.item().value===props.item().fallback} data-tip={`기본값 ${number(props.item().fallback)}`}
            onClick={()=>{ setWrong(()=>false); props.item().save(props.item().fallback); }}>기본값</button>
        </div>
        <span class={wrong()?css.danger:css.muted}>{number(props.item().min)}~{number(props.item().max)} 사이 정수</span>
      </div>
    </Labeled>
  );
}

const pad2 = (n: number) => String(n).padStart(2, "0");
const formatMinutes = (minutes: number) => `${pad2(Math.floor(minutes / 60) % 24)}:${pad2(minutes % 60)}`;
const HOURS = Array.from({ length: 24 }, (_, h) => ({ value: String(h), label: pad2(h) }));
const MINUTES = Array.from({ length: 60 }, (_, m) => ({ value: String(m), label: pad2(m) }));

function parseTime(raw: string): number | null {
  const match = raw.trim().match(/^(\d{1,2})\s*:\s*(\d{1,2})$/);
  if (!match) return null;
  const h = Number(match[1]), m = Number(match[2]);
  if (!Number.isInteger(h) || !Number.isInteger(m) || h < 0 || h > 23 || m < 0 || m > 59) return null;
  return h * 60 + m;
}

function Time(props:{item:Accessor<TimeField>}) {
  const media = window.matchMedia(responsive.compact);
  const [compact, setCompact] = createSignal(media.matches);
  const [wrong, setWrong] = createSignal(false);
  onSettled(() => {
    const sync = () => setCompact(() => media.matches);
    media.addEventListener("change", sync);
    return () => media.removeEventListener("change", sync);
  });
  const formatted = () => formatMinutes(props.item().value);
  function commit(input: HTMLInputElement) {
    const field = props.item();
    const next = parseTime(input.value);
    if (next === null) { setWrong(() => true); input.value = formatMinutes(field.value); return; }
    setWrong(() => false);
    input.value = formatMinutes(next);
    if (next !== field.value) field.save(next);
  }
  return (
    <Labeled id={props.item().id} label={props.item().label} hint={props.item().hint}>
      <Show when={compact()} fallback={
        <div class={css.stack}>
          <div class={css.numericInputRow}>
            <input aria-labelledby={`field-${props.item().id}`} aria-invalid={wrong() ? "true" : undefined}
              inputmode="numeric" placeholder="22:00" value={formatted()}
              onBlur={e => commit(e.currentTarget)}
              onKeyDown={e => {
                if (e.key === "Enter" && !e.isComposing) commit(e.currentTarget);
                if (e.key === "Escape") { e.stopPropagation(); e.currentTarget.value = formatted(); setWrong(() => false); }
              }} />
            <button disabled={props.item().value === props.item().fallback} data-tip={`기본값 ${formatMinutes(props.item().fallback)}`}
              onClick={() => { setWrong(() => false); props.item().save(props.item().fallback); }}>기본값</button>
          </div>
          <Show when={wrong()}><span class={css.danger}>00:00 ~ 23:59 형식으로 입력하세요</span></Show>
        </div>
      }>
        <WheelPicker title={props.item().label} icon={<Clock aria-hidden="true"/>} display={formatted()} separator=":"
          columns={[
            { label: "시", options: HOURS, value: String(Math.floor(props.item().value / 60) % 24) },
            { label: "분", options: MINUTES, value: String(props.item().value % 60) },
          ]}
          confirm={([h, m]) => {
            const next = Number(h) * 60 + Number(m);
            if (next !== props.item().value) props.item().save(next);
          }} />
      </Show>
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
  const badge = () => <Show when={props.item().badge}>{badge=>{ const Icon = ICONS[badge().icon]; return <span class={css.noteBadge} title={badge().label} role="img" aria-label={badge().label}><Icon aria-hidden="true"/></span>; }}</Show>;
  return (
    <Show when={props.item().label} fallback={<p class={tone()}>{badge()}{props.item().text}</p>}>{label=>(
      <Labeled id={props.item().id} label={label()} hint={props.item().hint}>
        <span class={tone()}>{badge()}{props.item().text}</span>
      </Labeled>
    )}</Show>
  );
}

function Meter(props:{item:Accessor<MeterField>}) {
  let root!: HTMLDivElement;
  createEffect(() => props.item().percent, percent => {
    root.style.setProperty("--meter-percent", String(percent));
  });
  const level = () => css.level[props.item().level];
  return (
    <div class={css.meter} ref={root}>
      <span class={css.meterLabel}><span data-meter-label-text>{props.item().label}</span></span>
      <div class={css.track}><div class={`${css.fill} ${level()}`}/></div>
      <Show when={props.item().action}>{action=><div class={css.meterAction}><Button item={action}/></div>}</Show>
      <Show when={props.item().aside}>{aside=><span class={css.meterAside}><span data-meter-label-text>{aside()}</span></span>}</Show>
      <div class={css.meterPercentTrack}><span class={`${css.meterPercent} ${level()}`}>{props.item().percent}%</span></div>
    </div>
  );
}

function Picture(props:{item:Accessor<PictureField>}) {
  return <img class={css.picture} src={props.item().src} alt={props.item().alt}/>;
}
