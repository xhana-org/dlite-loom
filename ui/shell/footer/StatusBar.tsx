import { createEffect, createMemo, For, onSettled, Show } from "solid-js";
import { PinPane } from "../../screens/session/preview/PinPane";
import { atEnd, pin, pinned, shownSessionId, showUsage, unpin, usageShown, viewOf, widen } from "../../screens/session/state/views";
import { can } from "../../services/host";
import { accountParts } from "../../shared/accounts";
import { ProviderIcon } from "../../shared/components/ProviderIcon";
import { openMenu } from "../../shared/interactions/contextMenu";
import { dragSource, dropZone } from "../../shared/interactions/drag";
import { buildFooterMenu } from "../../shared/interactions/menus";
import { press } from "../../shared/interactions/press";
import { ERRORS, level, percent, span } from "../../shared/quotaFormat";
import { accountLabel } from "../../shared/state/agentRegistry";
import { setting } from "../../shared/state/settings";
import { openUsage, usageReports } from "../../shared/state/usage";
import * as css from "./StatusBar.css";

/** The app's bottom bar: the usage and the views pinned to it, lined up from its left and its right end. */
export function StatusBar() {
  return <footer class={css.bar} onContextMenu={e => {
    if (openMenu(e.clientX, e.clientY, buildFooterMenu({ usageShown: usageShown(), canManage: can("manage"), showUsage }))) e.preventDefault();
  }}><Side end={false} /><Side end={true} /></footer>;
}

function Side(props: { end: boolean }) {
  const ids = createMemo(() => pinned("footer").filter(v => atEnd(v.id) === props.end).map(v => v.id), { name: "StatusBar.ids" });
  return <div ref={el => dropZone(el, "footer", { axis: "x", onDrop: (item, at) => pin(item.id, "footer", at, props.end) })}
    class={css.side} data-end={props.end ? "" : undefined}>
    <For each={ids()}>{id => <Item id={id} end={props.end} />}</For>
  </div>;
}

function Item(props: { id: string; end: boolean }) {
  let item!: HTMLDivElement;
  const entry = createMemo(() => viewOf(props.id), { name: "StatusBar.entry" });
  const usage = () => entry()?.view.kind === "usage";
  const weight = () => entry()?.weight ?? 1;
  // The usage is at first as wide as what it says.
  const width = () => usage() && weight() === 1 ? "" : `${weight() * css.WIDTH}px`;
  createEffect(width, value => { item.style.width = value; });
  const resize = (width: number) => widen(props.id, Math.max(40, width) / css.WIDTH);
  const grow = () => props.end ? -1 : 1;
  return <div ref={item} class={css.item} data-drag-id={props.id}>
      <Show when={usage()} fallback={<div class={css.view}>
        <PinPane id={props.id} side="footer" shown home={null} previews={null} onUnpin={id => { const session = shownSessionId(); if (session !== null) unpin(id, session); }} />
      </div>}><Usage id={props.id} /></Show>
      <div class={css.separator} role="separator" aria-orientation="vertical" aria-label="너비 조정" tabindex={0} onDblClick={() => widen(props.id, 1)}
        onPointerDown={e => { const from = item.offsetWidth, kept = weight(); press(e, { start() {}, move: (_, dx) => resize(from + dx * grow()), end: done => { if (!done) widen(props.id, kept); } }); }}
        onKeyDown={e => { const way = e.key === "ArrowRight" ? 12 : e.key === "ArrowLeft" ? -12 : 0; if (way) resize(item.offsetWidth + way * grow()); }} />
  </div>;
}

function Usage(props: { id: string }) {
  let bar!: HTMLButtonElement;
  const used = () => setting("usage.showUsed");
  /** Says the whole when it fits, else no more than the numbers. */
  function fit() {
    delete bar.dataset.tight;
    if (bar.scrollWidth > bar.clientWidth) bar.dataset.tight = "";
  }
  createEffect(() => [pinned("footer"), usageReports(), used()], () => { const frame = requestAnimationFrame(fit); return () => cancelAnimationFrame(frame); });
  onSettled(() => {
    const observer = new ResizeObserver(fit);
    observer.observe(bar.closest("footer")!);
    return () => observer.disconnect();
  });
  return (
    <button ref={bar} class={css.summary} data-tip="사용량 자세히 보기" onClick={() => openUsage()}
      onPointerDown={e => { const item = e.currentTarget.parentElement; if (e.isPrimary) dragSource(e, { kind: "usage", id: props.id }, { float: () => item }); }}>
      <For each={usageReports()} fallback="사용량">{r=>(
        <span class={css.agent}>
          <ProviderIcon provider={accountParts(r.account).agent} name={accountLabel(r.account)} class={css.providerIcon}/>
          <b class={css.long}>{accountLabel(r.account)}</b>
          <span>
            <Show when={!r.error} fallback={r.error?ERRORS[r.error]:""}>
              <Show when={r.windows.length} fallback="조회 전">
                <For each={r.windows.filter(w=>w.summary)}>{(w,i)=>(
                  <>{i()?" · ":""}<span class={css.long}>{span(w)}{" "}</span><span class={css.level[level(w)]}>{percent(w,used())}%</span></>
                )}</For>
              </Show>
            </Show>
          </span>
        </span>
      )}</For>
      <Show when={usageReports().length}><span class={css.long}>{used()?"사용됨":"남음"}</span></Show>
    </button>
  );
}
