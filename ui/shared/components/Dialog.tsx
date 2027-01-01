import { shouldReduceMotion } from "../state/settings";
import ChevronDown from "@lucide/solid/icons/chevron-down";
import ChevronLeft from "@lucide/solid/icons/chevron-left";
import ChevronRight from "@lucide/solid/icons/chevron-right";
import Bell from "@lucide/solid/icons/bell";
import Bot from "@lucide/solid/icons/bot";
import Bug from "@lucide/solid/icons/bug";
import ChartColumn from "@lucide/solid/icons/chart-column";
import Clock from "@lucide/solid/icons/clock";
import GripVertical from "@lucide/solid/icons/grip-vertical";
import RotateCw from "@lucide/solid/icons/rotate-cw";
import Scale from "@lucide/solid/icons/scale";
import Settings from "@lucide/solid/icons/settings";
import X from "@lucide/solid/icons/x";
import Gauge from "@lucide/solid/icons/gauge";
import MessagesSquare from "@lucide/solid/icons/messages-square";
import Smartphone from "@lucide/solid/icons/smartphone";
import SquareTerminal from "@lucide/solid/icons/square-terminal";
import Type from "@lucide/solid/icons/type";
import Network from "@lucide/solid/icons/network";
import Moon from "@lucide/solid/icons/moon";
import Sun from "@lucide/solid/icons/sun";
import Trash from "@lucide/solid/icons/trash";
import Unplug from "@lucide/solid/icons/unplug";
import Zap from "@lucide/solid/icons/zap";
import { responsive } from "../tokens/responsive";
import { CyclePicker } from "./CyclePicker";
import { Dropdown } from "./Dropdown";
import { Led } from "./Led";
import { InlineGhost } from "./InlineGhost";
import { MatrixToggle } from "./MatrixToggle";
import { NumberStepper } from "./NumberStepper";
import { ProviderIcon } from "./ProviderIcon";
import { SlideToggle } from "./SlideToggle";
import { WheelPicker } from "./WheelPicker";
import { createEffect, createMemo, createSignal, For, onSettled, Show, untrack, type Accessor, type Component } from "solid-js";
import { closeDialog, openedDialog, type ActionRowField, type ChoiceField, type CountField, type CycleField, type DialogButton, type DialogIcon, type DialogItem, type DialogSection, type MeterField, type NoteField, type OpenDialog, type PictureField, type RowField, type SelectField, type SwitchField, type TextField, type TimeField } from "../interactions/dialog";
import { dragSource, dropZone } from "../interactions/drag";
import { handleInlineCompleteKey } from "../interactions/inlineComplete";
import { attachSheetPull, type SheetPullHandle } from "../interactions/sheetPull";
import { canPullFrom, followHorizontalDrag, framePull, settlesOpen } from "../interactions/horizontalPull";
import { moveId } from "../quotaFormat";
import * as css from "./Dialog.css";

// 화면에 하나만 마운트되는 다이얼로그 껍데기 — 무엇을 띄울지는 interactions/dialogs가 정하고,
// 여기는 그리기·모달·닫기·목차 이동과 숫자 칸의 입력 상태만 한다.

export function Dialog() {
  return <Show when={openedDialog()} keyed>{open => <Panel open={open}/>}</Show>;
}

const ICONS: Record<DialogIcon, Component<{"aria-hidden"?:"true"}>> = {
  settings: Settings, close: X, refresh: RotateCw, chart: ChartColumn, "text-size": Type, chat: MessagesSquare, usage: Gauge, terminal: SquareTerminal, mobile: Smartphone, notify: Bell, agent: Bot,
  tailnet: Network, direct: Zap, unlink: Unplug, license: Scale, sun: Sun, moon: Moon, bug: Bug, trash: Trash,
};
/** 섹션 그림(없으면 아무것도). */
function SectionIcon(props:{icon?:DialogIcon}) {
  return <Show when={props.icon} keyed>{icon=>{
    const Icon = ICONS[icon];
    return <span class={css.sectionIcon}><Icon aria-hidden="true"/></span>;
  }}</Show>;
}

/** 같은 id의 칸은 값이 바뀌어도 제자리에서 고친다 — 입력 중인 칸이 다시 만들어지지 않게. */
const itemKey = (item:DialogItem) => `${item.kind}:${item.id}`;

function Panel(props:{open:OpenDialog}) {
  let panel:HTMLDialogElement|undefined;
  let list:HTMLDivElement|undefined;
  const view = createMemo(() => props.open.view());
  const [selected,setShown] = createSignal<string>();
  const shown = () => selected() ?? props.open.section ?? "";
  const heading = () => `dialog-${props.open.id}`;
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
  let pullHandle: SheetPullHandle | undefined;
  /** 시트는 내려가는 모습을 보인 뒤 닫는다. */
  function dismiss() {
    if (pullHandle) pullHandle.dismiss();
    else closeDialog(props.open.id);
  }
  onSettled(()=>{
    const element = panel;
    if(!element)return;
    pullHandle = attachSheetPull(element, {
      enabled: sheet,
      onDismiss: () => closeDialog(props.open.id),
      reducedMotion: shouldReduceMotion,
    });
    const cancel = (event:Event) => { event.preventDefault(); dismiss(); };
    const outside = (event:MouseEvent) => { if(event.target===element && sheet())dismiss(); };
    element.addEventListener("cancel",cancel);
    element.addEventListener("click",outside);
    element.showModal();
    return ()=>{ pullHandle?.stop(); pullHandle = undefined; element.removeEventListener("cancel",cancel); element.removeEventListener("click",outside); element.close(); };
  });
  const navigable = () => view().nav && view().size==="wide";
  /** 지금 보이는 섹션 — 고른 것이 사라졌으면 넓은 화면은 첫 섹션, 좁은 화면은 목차(null). */
  const current = () => {
    const sections = view().sections;
    const pages = sections.filter(section=>!section.run);
    const picked = pages.find(section=>section.id===shown());
    return picked ?? (compact() ? null : pages[0] ?? null);
  };
  const onList = () => navigable() && compact() && !current();
  function open(id:string) {
    setShown(()=>id);
    if(list)list.scrollTop = 0;
  }
  const visible = () => {
    if(!navigable())return view().sections.filter(section=>!section.run);
    const section = current();
    return section ? [section] : [];
  };
  // A memo: the view is rebuilt on every change it reads, and only new labels need measuring again.
  const meterLabels = createMemo(() =>
    visible()
      .flatMap(s => [...s.items, ...(s.groups?.flatMap(g => g.items) ?? [])]
        .filter((i): i is MeterField => i.kind === "meter")
        .map(i => `${i.label}\u0001${i.aside ?? ""}`))
      .join("\0"));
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
  const inlineHeader = () => navigable() && !compact();
  return (
    <dialog class={view().size==="wide"?css.wide:css.narrow} data-paged={navigable()?"":undefined}
      aria-labelledby={inlineHeader()?undefined:heading()} aria-label={inlineHeader()?view().title:undefined} ref={panel}>
      <div class={css.grabber} aria-hidden="true"/>
      <Show when={!inlineHeader()}>
        <div class={css.header}>
          <Show when={(navigable() && compact() ? current()?.icon : undefined) ?? view().icon} keyed>{icon=>{
            const Icon = ICONS[icon];
            return <span class={css.titleIcon}><Icon aria-hidden="true"/></span>;
          }}</Show>
          <strong id={heading()}>{navigable() && compact() ? current()?.title ?? view().title : view().title}</strong>
          <Show when={view().status}>{status=><span class={css.danger} role="status">{status()}</span>}</Show>
          <Items items={view().header}/>
          <Show when={navigable() && compact() && current()}>
            <button class={css.back} aria-label={`${view().title} 목록`} onClick={()=>open("")}><ChevronLeft aria-hidden="true"/></button>
          </Show>
        </div>
      </Show>
      <div class={css.body}>
        <Show when={navigable() && (!compact() || onList())}>
          <nav class={css.nav} data-scroll aria-label={`${view().title} 분류`}>
            <div class={css.navList}>
            <For each={view().sections} keyed={section=>section.id}>{section=>(
              <button aria-current={current()?.id===section().id?"true":"false"}
                data-bottom={section().bottom?"yes":undefined}
                onClick={()=>{ const run = section().run; if(run)run(); else open(section().id); }}>
                <SectionIcon icon={section().icon}/>
                <span class={css.navLabel}>{section().title}</span>
                <Show when={compact() && !section().run}><ChevronRight aria-hidden="true"/></Show>
              </button>
            )}</For>
            </div>
          </nav>
        </Show>
        <Show when={!onList()}>
          <div class={css.sections} data-scroll ref={el => {
            list = el;
            dropZone(el, "dialogSections", {
              onDrop: (item, at, ids) => view().reorderSections?.(moveId(ids, item.id, at)),
            });
          }}>
            <Items items={view().banner}/>
            <For each={visible()} keyed={section=>section.id}
              fallback={<Show when={view().empty}>{empty=><p class={css.muted}>{empty()}</p>}</Show>}>
              {section=>(
                <Section section={section}
                  reorderable={Boolean(view().reorderSections) && visible().length > 1}
                  status={inlineHeader() ? view().status : undefined}
                  trailing={inlineHeader() ? view().header : undefined}/>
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

function Section(props:{
  section:Accessor<DialogSection>;
  reorderable?:boolean;
  status?:string;
  trailing?:DialogItem[];
}) {
  // 쪽이 바뀌면 카드 묶음을 새로 그리며, 깊어지면 오른쪽에서, 얕아지면 왼쪽에서 밀려 들어온다.
  let depth: number | undefined;
  const slide = () => {
    const next = untrack(() => props.section().page?.depth);
    const way = depth === undefined || next === undefined || next === depth ? undefined : next > depth ? "forward" : "back";
    depth = next;
    return way;
  };
  // 돌아갈 곳이 있는 쪽은 오른쪽으로 끌면 손가락을 따라오고, 놓으면 돌아가거나 제자리로 온다.
  const pull = framePull();
  onSettled(() => () => pull.cancel());
  let drag: ReturnType<typeof followHorizontalDrag> | undefined;
  function endDrag(e: TouchEvent) {
    drag?.end(e);
    drag = undefined;
  }
  function beginDrag(e: TouchEvent, page: HTMLElement) {
    endDrag(e);
    const back = props.section().page?.back;
    if (!back || !canPullFrom(e, page)) return;
    let width = 0, progress = 0;
    drag = followHorizontalDrag(e, 1, {
      move(offset) {
        if (!width) {
          width = page.clientWidth || 1;
          delete page.dataset.settling;
          page.dataset.pulling = "";
        }
        progress = Math.min(1, Math.max(0, offset / width));
        pull.schedule(() => page.style.setProperty("--page-pull", `${progress * width}px`));
      },
      release(speed) {
        pull.cancel();
        if (width && settlesOpen(progress, speed)) { back(); return; }
        delete page.dataset.pulling;
        if (!shouldReduceMotion()) page.dataset.settling = "";
        page.style.removeProperty("--page-pull");
      },
    });
  }
  return (
    <section class={css.section} data-drag-id={props.section().id}
      aria-label={props.section().title}>
      <Show when={props.section().title}>
      <div class={css.sectionHead} data-reorderable={props.reorderable?"":undefined}
        onPointerDown={e => {
          if (props.reorderable && !(e.target as Element | null)?.closest("button"))
            dragSource(e, { kind: "dialogSection", id: props.section().id });
        }}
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
        <Show when={props.status}>{status=><span class={css.danger} role="status">{status()}</span>}</Show>
        <Show when={props.trailing?.length}><Items items={props.trailing ?? []}/></Show>
      </div>
      </Show>
      <Show when={props.section().groups?.length} fallback={
        <Show when={props.section().items.length}
          fallback={<Show when={props.section().empty}>{empty=><p class={css.muted}>{empty()}</p>}</Show>}>
          <div class={css.card}><Items items={props.section().items}/></div>
        </Show>
      }>
        <Show when={props.section().page?.id ?? "-"} keyed>{_page => { const way = slide(); return (
        <div class={css.groupList} data-slide={way}
          ref={el => { if (way) requestAnimationFrame(() => el.closest("[data-scroll]")?.scrollTo({ top: 0 })); }}
          onTouchStart={e => beginDrag(e, e.currentTarget)}
          onTouchMove={e => drag?.move(e)}
          onTouchEnd={endDrag}
          onTouchCancel={endDrag}
          onTransitionEnd={e => { if (e.target === e.currentTarget) delete e.currentTarget.dataset.settling; }}>
          <For each={props.section().groups} keyed={g => g.id}>{group => (
            <div class={css.group}>
              <Show when={group().title || group().hint || group().badge || group().back || group().actions?.length}>
                <div class={css.groupHead}>
                  <Show when={group().back}>{back =>
                    <button class={css.groupBack} type="button" aria-label="뒤로" data-tip="뒤로" onClick={()=>back()()}><ChevronLeft aria-hidden="true"/></button>}
                  </Show>
                  <Show when={group().provider}>{provider =>
                    <ProviderIcon provider={provider()} name={group().title ?? provider()} class={css.providerIcon}/>}
                  </Show>
                  <Show when={group().badge} keyed>{badge => {
                    const Icon = ICONS[badge.icon];
                    return <span class={css.groupBadge} data-tip={badge.label} role="img" aria-label={badge.label}><Icon aria-hidden="true"/></span>;
                  }}</Show>
                  <Show when={group().title}>{t => <h4>{t()}</h4>}</Show>
                  <Show when={group().hint}>{h => <span class={css.groupHint}>{h()}</span>}</Show>
                  <Show when={group().actions?.length}>
                    <span class={css.groupActions}><Items items={group().actions ?? []}/></span>
                  </Show>
                </div>
              </Show>
              <Show when={group().items.length}>
                <div class={css.card}><Items items={group().items}/></div>
              </Show>
            </div>
          )}</For>
        </div>
        ); }}</Show>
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
    case "row": return <Row item={as<RowField>()}/>;
    case "actions": return <ActionRow item={as<ActionRowField>()}/>;
    case "choice": return <Choice item={as<ChoiceField>()}/>;
    case "select": return <Select item={as<SelectField>()}/>;
    case "cycle": return <Cycle item={as<CycleField>()}/>;
    case "switch": return <Switch item={as<SwitchField>()}/>;
    case "count": return <Count item={as<CountField>()}/>;
    case "time": return <Time item={as<TimeField>()}/>;
    case "text": return <Text item={as<TextField>()}/>;
    case "note": return <Note item={as<NoteField>()}/>;
    case "meter": return <Meter item={as<MeterField>()}/>;
    case "picture": return <Picture item={as<PictureField>()}/>;
  }
}

function Button(props:{item:Accessor<DialogButton>}) {
  const cls = () => props.item().primary ? css.primary : props.item().danger ? css.dangerBtn : undefined;
  return <Show when={props.item().icon} keyed fallback={
    <button class={cls()} disabled={props.item().disabled} data-tip={props.item().title}
      aria-pressed={props.item().pressed===undefined?undefined:props.item().pressed?"true":"false"}
      onClick={()=>props.item().run()}>{props.item().label}</button>
  }>{icon=>{
    const Icon = ICONS[icon];
    return <Show when={props.item().showLabel} fallback={
      <button class={css.iconButton} disabled={props.item().disabled} aria-label={props.item().label}
        aria-pressed={props.item().pressed===undefined?undefined:props.item().pressed?"true":"false"}
        data-tone={props.item().tone}
        data-danger={props.item().danger?"":undefined}
        data-spinning={props.item().spinning?"":undefined}
        data-tip={props.item().title ?? props.item().label} onClick={()=>props.item().run()}><Icon aria-hidden="true"/></button>
    }>
      <button class={cls()} disabled={props.item().disabled} data-tip={props.item().title}
        aria-pressed={props.item().pressed===undefined?undefined:props.item().pressed?"true":"false"}
        onClick={()=>props.item().run()}><Icon aria-hidden="true"/><span>{props.item().label}</span></button>
    </Show>;
  }}</Show>;
}

function Row(props:{item:Accessor<RowField>}) {
  return <div class={css.pickRow} data-current={props.item().current?"":undefined}>
    <button class={css.pick} disabled={!props.item().run} aria-current={props.item().current?"true":undefined}
      onClick={()=>props.item().run?.()}>
      <Led state={props.item().led} label={props.item().state}/>
      <Show when={props.item().provider}>{provider=>
        <ProviderIcon provider={provider()} name={props.item().label} class={css.providerIcon}/>}
      </Show>
      <span class={css.pickLabel}>{props.item().label}</span>
      <Show when={props.item().sub}>{sub=><span class={css.pickSub}>{sub()}</span>}</Show>
      <span class={css.pickText}>{props.item().text}</span>
    </button>
    <Show when={props.item().action}>{action=><Button item={action}/>}</Show>
  </div>;
}

function ActionRow(props:{item:Accessor<ActionRowField>}) {
  return (
    <div class={css.actionRow}>
      <For each={props.item().buttons} keyed={b=>b.id}>{button=><Button item={button}/>}</For>
    </div>
  );
}

/** 이름·설명이 왼쪽, 고르는 것이 오른쪽에 서는 한 줄. */
function Labeled(props:{
  id:string;
  label:string;
  hint?:string;
  status?:{text:string; onClick:()=>void; disabled?:boolean};
  children:any;
}) {
  return (
    <div class={css.row}>
      <div class={css.text} id={`field-${props.id}`}>
        <div class={css.titleLine}>
          <b>{props.label}</b>
          <Show when={props.status}>{status=>(
            <button type="button" class={css.inlineStatus} disabled={status().disabled}
              onClick={()=>status().onClick()}>{status().text}</button>
          )}</Show>
        </div>
        <Show when={props.hint}>{hint=><span>{hint()}</span>}</Show>
      </div>
      {props.children}
    </div>
  );
}

function Choice(props:{item:Accessor<ChoiceField>}) {
  const toggle = () => (
    <SlideToggle label={props.item().label} options={props.item().options}
      value={props.item().value} pick={value=>props.item().pick(value)}/>
  );
  return <Show when={props.item().inline} fallback={
    <Labeled id={props.item().id} label={props.item().label} hint={props.item().hint}>
      {toggle()}
    </Labeled>
  }>{toggle()}</Show>;
}

function Select(props:{item:Accessor<SelectField>}) {
  const media = window.matchMedia(responsive.compact);
  const [compact, setCompact] = createSignal(media.matches);
  onSettled(() => {
    const sync = () => setCompact(() => media.matches);
    media.addEventListener("change", sync);
    return () => media.removeEventListener("change", sync);
  });
  const picked = () => props.item().options.find(option=>option.value===props.item().value);
  return (
    <Labeled id={props.item().id} label={props.item().label} hint={picked()?.hint ?? props.item().hint}>
      <Show when={compact()} fallback={
        <Dropdown data-dropdown="quiet" class={css.select} aria-labelledby={`field-${props.item().id}`} disabled={props.item().disabled}
          value={props.item().value} onChange={e=>props.item().pick(e.currentTarget.value)}>
          <For each={props.item().options} keyed={option=>option.value}>{option=>
            <option value={option().value} selected={option().value===props.item().value}>{option().label}</option>}
          </For>
        </Dropdown>
      }>
        <WheelPicker
          title={props.item().label}
          loop={false}
          disabled={props.item().disabled}
          columns={[{ label: props.item().label, options: props.item().options, value: props.item().value }]}
          trigger={open => (
            <button type="button" class={css.selectTrigger} data-select-trigger=""
              aria-labelledby={`field-${props.item().id}`} aria-haspopup="dialog"
              disabled={props.item().disabled} onClick={open}>
              <span>{picked()?.label ?? props.item().value}</span>
              <ChevronDown aria-hidden="true"/>
            </button>
          )}
          confirm={([next]) => {
            if (next !== undefined && next !== props.item().value) props.item().pick(next);
          }}
        />
      </Show>
    </Labeled>
  );
}

function Cycle(props:{item:Accessor<CycleField>}) {
  const picked = () => props.item().options.find(option=>option.value===props.item().value);
  const advance = () => {
    const item = props.item();
    if (item.disabled || item.options.length < 2) return;
    const idx = item.options.findIndex(o => o.value === item.value);
    const next = item.options[(idx < 0 ? 0 : idx + 1) % item.options.length];
    if (next) item.pick(next.value);
  };
  const status = () => ({
    text: picked()?.label ?? "",
    disabled: props.item().disabled || props.item().options.length < 2,
    onClick: advance,
  });
  const control = () => (
    <CyclePicker
      label={props.item().inline ? props.item().label : undefined}
      aria-labelledby={props.item().inline ? undefined : `field-${props.item().id}`}
      disabled={props.item().disabled}
      options={props.item().options}
      value={props.item().value}
      pick={value=>props.item().pick(value)}
    />
  );
  return <Show when={props.item().inline} fallback={
    <Labeled id={props.item().id} label={props.item().label} hint={picked()?.hint ?? props.item().hint} status={status()}>
      {control()}
    </Labeled>
  }>{control()}</Show>;
}

function Switch(props:{item:Accessor<SwitchField>}) {
  const toggle = () => (
    <MatrixToggle aria-labelledby={`field-${props.item().id}`} disabled={props.item().disabled}
      checked={props.item().checked} toggle={next => props.item().toggle(next)} />
  );
  const status = () => ({
    text: props.item().checked ? (props.item().onLabel ?? "On") : (props.item().offLabel ?? "Off"),
    disabled: props.item().disabled,
    onClick: () => { if (!props.item().disabled) props.item().toggle(!props.item().checked); },
  });
  return (
    <Labeled id={props.item().id} label={props.item().label} hint={props.item().hint} status={status()}>
      <Show when={props.item().action} fallback={toggle()}>{action=>(
        <span class={css.switchAction}><Button item={action}/>{toggle()}</span>
      )}</Show>
    </Labeled>
  );
}

function Count(props:{item:Accessor<CountField>}) {
  return (
    <Labeled id={props.item().id} label={props.item().label} hint={props.item().hint}>
      <NumberStepper
        aria-labelledby={`field-${props.item().id}`}
        value={props.item().value}
        min={props.item().min}
        max={props.item().max}
        fallback={props.item().fallback}
        unit={props.item().unit}
        save={next => props.item().save(next)}
      />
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
  let input!:HTMLInputElement;
  const [typed,setTyped] = createSignal("");
  /** 쓴 글로 시작하는 말의 나머지. */
  const suggestion = () => {
    const text = typed();
    const word = text && props.item().complete?.find(word => word.toLowerCase().startsWith(text.toLowerCase()));
    return word && word.length > text.length ? { typed: text, completion: word.slice(text.length), accepted: word } : null;
  };
  function accept() {
    const word = suggestion()?.accepted;
    if(!word)return;
    input.value = word;
    setTyped(()=>word);
    input.focus();
  }
  function commit() {
    if(input.value.trim()!==props.item().value)props.item().save(input.value.trim());
  }
  /** 보내는 칸: 쓴 것이 있을 때만 보내고 비운다. */
  function send() {
    const text = suggestion()?.accepted ?? input.value.trim();
    if(!text || props.item().disabled)return;
    props.item().save(text);
    input.value = "";
    setTyped(()=>"");
  }
  const field = () => (
    <input ref={input} class={css.textInput} value={props.item().value}
      aria-labelledby={props.item().submit ? undefined : `field-${props.item().id}`}
      aria-label={props.item().submit ? props.item().label : undefined}
      placeholder={props.item().placeholder} autocomplete="off" autocapitalize="none" disabled={props.item().disabled}
      onInput={e=>{ const text = e.currentTarget.value; setTyped(()=>text); }}
      onBlur={()=>{ if(!props.item().submit)commit(); }}
      onKeyDown={e=>{
        if(e.key==="Enter" && !e.isComposing){ if(props.item().submit)send(); else commit(); }
        if(handleInlineCompleteKey(e, input, suggestion(), accept))return;
        if(e.key==="Escape"){ e.stopPropagation(); input.value = props.item().value; setTyped(()=>""); }
      }}/>
  );
  return (
    <Show when={props.item().submit} fallback={
      <Labeled id={props.item().id} label={props.item().label} hint={props.item().hint}>{field()}</Labeled>
    }>{label=>(
      <div class={css.submitRow}>
        <span class={css.completing}>
          {field()}
          <InlineGhost class={css.completion} suggestion={suggestion()} onAccept={accept}/>
        </span>
        <button type="button" disabled={!typed().trim() || props.item().disabled} onClick={send}>{label()}</button>
      </div>
    )}</Show>
  );
}

function Note(props:{item:Accessor<NoteField>}) {
  const tone = () => ({warn:css.warn, danger:css.danger, muted:css.muted})[props.item().tone ?? "muted"];
  const badge = () => <Show when={props.item().badge} keyed>{badge=>{
    const Icon = ICONS[badge.icon];
    return <span class={css.noteBadge} title={badge.label} role="img" aria-label={badge.label}><Icon aria-hidden="true"/></span>;
  }}</Show>;
  return (
    <Show when={props.item().label} fallback={
      <Show when={props.item().action} fallback={<p class={tone()}>{badge()}{props.item().text}</p>}>{action=>(
        <div class={css.noteRow}>
          <p class={tone()}>{badge()}{props.item().text}</p>
          <Button item={action}/>
        </div>
      )}</Show>
    }>{label=>(
      <Labeled id={props.item().id} label={label()} hint={props.item().hint}>
        <Show when={props.item().action} fallback={<span class={tone()}>{badge()}{props.item().text}</span>}>{action=>(
          <div class={css.noteValueAction}>
            <span class={tone()}>{badge()}{props.item().text}</span>
            <Button item={action}/>
          </div>
        )}</Show>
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
