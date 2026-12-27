import { dragSource, dropZone } from "../../../shared/interactions/drag";
import ArrowLeft from "@lucide/solid/icons/arrow-left";
import ArrowRight from "@lucide/solid/icons/arrow-right";
import ChevronsRight from "@lucide/solid/icons/chevrons-right";
import House from "@lucide/solid/icons/house";
import Plus from "@lucide/solid/icons/plus";
import RotateCw from "@lucide/solid/icons/rotate-cw";
import Search from "@lucide/solid/icons/search";
import Undo2 from "@lucide/solid/icons/undo-2";
import Star from "@lucide/solid/icons/star";
import X from "@lucide/solid/icons/x";
import { createEffect, createMemo, createSignal, For, onSettled, Show } from "solid-js";
import { openMenu as openContextMenu } from "../../../shared/interactions/contextMenu";
import { followHorizontalDrag, framePull, settlesOpen } from "../../../shared/interactions/horizontalPull";
import { shouldReduceMotion } from "../../../shared/state/settings";
import { animation as timing } from "../../../shared/tokens/theme.css";
import { buildViewMenu } from "../../../shared/interactions/menus";
import { isBookmarked, toggleBookmark } from "../state/bookmarks";
import { addressOf, titleOf, webGuess, type PreviewView } from "../state/previewView";
import type { PaneSide } from "../../../services/workspaces";
import { canPin, canStep, close, navigate, reload, step, viewOf, type SessionPreviews } from "../state/views";
import { createTimeline } from "./DiffTimeline";
import { TabCount } from "./TabCount";
import { ViewBody } from "./ViewBody";
import { operable, PluginButton, ViewIcon } from "./ViewLabel";
import * as css from "./PreviewPane.css";

const BLANK: PreviewView = { kind: "blank" };

/** A session's preview tabs, under one address bar. In the compact layout the shown tab takes the
 * whole screen without a tab strip; the tab-count button opens the list of tabs. */
export function PreviewPane(props: {
  compact: boolean;
  previews: SessionPreviews;
  /** The session's folder: what the folder button opens and `diff` follows (null: home and drives). */
  home: string | null;
  /** The pane is up, on the session on screen. */
  shown: boolean;
  bindBack: (back: () => void) => void;
  onPin: (id: string, side: PaneSide) => void;
  /** Opens a browsed folder as a new workspace. */
  onAddWorkspace?: (path: string, name: string) => void;
}) {
  let addressInput: HTMLInputElement | undefined;
  const previews = props.previews;
  const active = previews.active;
  const ids = createMemo(() => previews.tabs().map(t => t.id), { name: "PreviewPane.ids" });
  const timeline = createTimeline(() => previews.tabs().some(t => t.view.kind === "diff") ? props.home : null);

  /** Compact: the list of tabs is up. */
  const [listing, setListing] = createSignal(false);
  function back() {
    if (listing()) {
      setListing(() => false);
      if (!previews.tabs().length) previews.hide();
    } else previews.hide();
  }
  props.bindBack(back);
  createEffect(() => props.compact && props.shown, shown => {
    if (!shown) setListing(() => false);
  });

  // The address bar edits a draft of the shown tab's address; Enter opens it in that tab.
  // Another address, of this tab or the next one shown, starts the draft over; the same one leaves what is typed.
  const address = createMemo(() => { const tab = active(); return tab ? addressOf(tab.view) : ""; }, { name: "PreviewPane.address" });
  const [draft, setDraft] = createSignal(() => address());
  const [invalid, setInvalid] = createSignal<boolean>(() => { address(); return false; });
  async function submit(e: SubmitEvent) {
    e.preventDefault();
    const target = draft().trim();
    if (!target) return;
    const into = active()?.id;
    try {
      if (!(await previews.go(target, { into, picked: true }))) setDraft(() => address());
    } catch (problem) {
      // No such file here: a host name typed without its scheme is a web address.
      const web = String(problem) === "path" ? webGuess(target) : null;
      if (web) await previews.go(web, { into }).catch(() => setInvalid(() => true));
      else setInvalid(() => true);
    }
  }

  function stepActive(direction: "back" | "forward") {
    const tab = active();
    if (tab) step(tab.id, direction);
  }
  function openBlank() {
    previews.open(BLANK);
    setListing(() => false);
    requestAnimationFrame(() => addressInput?.focus());
  }
  function openHome() {
    const tab = active();
    if (!tab) previews.open(BLANK);
    else if (tab.view.kind !== "blank") navigate(tab.id, BLANK);
    setListing(() => false);
  }
  function toggleStar() {
    const addr = address();
    if (!addr) return;
    void toggleBookmark({ title: titleOf(previews.active()?.view ?? BLANK), address: addr });
  }

  function tabZone(el: HTMLElement, axis: "x" | "y") {
    dropZone(el, "previewTabs", { axis, onDrop: (item, at) => previews.move(item.id, at) });
  }
  function dragTab(e: PointerEvent, id: string) {
    if (e.isPrimary) dragSource(e, { kind: "view", id }, {
      lift: () => { swipe = undefined; },
      hold: (x, y) => tabMenu(id, x, y),
    });
  }
  /** Compact: a card pulled out to the left closes its tab. */
  const slide = framePull();
  onSettled(() => () => slide.cancel());
  let swipe: ReturnType<typeof followHorizontalDrag> | undefined;
  function beginSwipe(e: TouchEvent, id: string, card: HTMLElement) {
    swipe = undefined;
    if (e.touches.length !== 1 || card.dataset.leaving !== undefined) return;
    let offset = 0;
    swipe = followHorizontalDrag(e, -1, {
      move(at) {
        offset = Math.min(0, at);
        slide.schedule(() => {
          card.dataset.swiping = "";
          card.style.setProperty("--swipe", `${offset}px`);
        });
      },
      release(speed) {
        slide.cancel();
        delete card.dataset.swiping;
        card.style.removeProperty("--swipe");
        if (!settlesOpen(-offset / card.offsetWidth, -speed)) return;
        if (shouldReduceMotion()) return previews.drop(id);
        card.dataset.leaving = "";
        const leaving = card.animate([{ translate: `${offset}px` }, { translate: "-110%", opacity: 0 }], { ...timing.expand, fill: "forwards" });
        leaving.onfinish = () => previews.drop(id);
      },
    });
  }
  function endSwipe(e: TouchEvent) {
    swipe?.end(e);
    swipe = undefined;
  }
  function tabMenu(id: string, x: number, y: number) {
    const tab = viewOf(id);
    if (tab) openContextMenu(x, y, buildViewMenu({
      pinned: false, pinnable: canPin(tab.view), hasSession: true,
      handlers: { pin: side => props.onPin(id, side), unpin() {}, close: () => close(id) },
    }));
  }
  function pick(id: string) {
    previews.select(id);
    setListing(() => false);
  }

  return <>
    <aside class={css.pane} aria-label="미리보기">
      {/* Desktop: the address bar over the tabs, rounded into one card. */}
      <div class={css.chrome}>
        <div class={css.toolbar}>
          <button type="button" class={`${css.tool} ${css.strong}`} aria-label="홈" data-tip="홈"
            onClick={openHome}>
            <House aria-hidden="true" />
          </button>
          <form class={css.addressBar} data-invalid={invalid() ? "yes" : undefined} onSubmit={e => void submit(e)}>
            <Search class={css.addressIcon} aria-hidden="true" />
            <input ref={el => { addressInput = el; }} class={css.address} type="text" spellcheck={false} autocomplete="off"
              aria-label="주소" placeholder="파일 경로, 웹 주소, diff, plugin/" aria-invalid={invalid() ? "true" : undefined}
              value={draft()} onInput={e => { setDraft(() => e.currentTarget.value); setInvalid(() => false); }}
              onFocus={e => e.currentTarget.select()}
              onKeyDown={e => { if (e.key === "Escape") { setDraft(() => address()); e.currentTarget.blur(); } }} />
            <div class={css.addressTools}>
              <button type="button" class={css.addressTool} data-history aria-label="뒤로" data-tip="뒤로"
                disabled={!canStep(active(), "back")} onClick={() => stepActive("back")}>
                <ArrowLeft aria-hidden="true" />
              </button>
              <button type="button" class={css.addressTool} data-history aria-label="앞으로" data-tip="앞으로"
                disabled={!canStep(active(), "forward")} onClick={() => stepActive("forward")}>
                <ArrowRight aria-hidden="true" />
              </button>
              <span class={css.addressDivider} data-history aria-hidden="true" />
              <button type="button" class={css.addressTool} aria-label="새로 고침" data-tip="새로 고침"
                disabled={!previews.active() || previews.active()?.view.kind === "blank"} onClick={() => { const tab = active(); if (tab) void reload(tab.id); }}>
                <RotateCw aria-hidden="true" />
              </button>
            </div>
          </form>
          <Show when={!props.compact}>
            <button type="button" class={css.fold} aria-label="미리보기 접기" data-tip="미리보기 접기"
              onClick={() => previews.hide()}>
              <ChevronsRight aria-hidden="true" />
            </button>
          </Show>
          {/* Compact: the tab count opens the list of tabs; the back button takes the spot the count had on the session. */}
          <Show when={props.compact}>
            <Show when={previews.tabs().length} fallback={
              <button type="button" class={css.tool} aria-label="새 탭" onClick={openBlank}><Plus aria-hidden="true" /></button>
            }>{count =>
              <TabCount small count={count()} label={`열린 탭 ${count()}개 보기`} onClick={() => setListing(() => true)} />}
            </Show>
            <button type="button" class={`${css.back} ${css.strong}`} aria-label="돌아가기" onClick={back}>
              <ArrowLeft aria-hidden="true" />
            </button>
          </Show>
        </div>
        <Show when={!props.compact}>
          <div class={css.tabStrip}>
            <div ref={el => tabZone(el, "x")} class={css.tabs} role="tablist" aria-label="열린 탭">
              <For each={ids()}>{id => {
                const view = () => viewOf(id)?.view ?? BLANK;
                return <div class={css.tab} data-drag-id={id} data-active={id === previews.active()?.id ? "yes" : undefined}>
                  <Show when={operable(view())}>{name => <PluginButton name={name()} />}</Show>
                  <button type="button" class={css.tabLabel} onPointerDown={e => dragTab(e, id)} role="tab" data-tip={addressOf(view()) || titleOf(view())}
                    onContextMenu={e => { e.preventDefault(); tabMenu(id, e.clientX, e.clientY); }}
                    aria-selected={id === previews.active()?.id ? "true" : "false"}
                    onClick={() => previews.select(id)}
                    onAuxClick={e => { if (e.button === 1) close(id); }}>
                    <Show when={!operable(view())}><ViewIcon view={view()} /></Show>
                    <span>{titleOf(view())}</span>
                  </button>
                  <button type="button" class={css.tabClose} aria-label={titleOf(view()) + " 닫기"}
                    onClick={() => close(id)}>
                    <X aria-hidden="true" />
                  </button>
                </div>;
              }}</For>
              <button type="button" class={css.newTab} aria-label="새 탭" data-tip="새 탭" onClick={openBlank}>
                <Plus aria-hidden="true" />
              </button>
            </div>
            <button type="button" class={css.bookmarkBtn}
              aria-label={isBookmarked(address()) ? "홈에서 제거" : "홈에 고정"}
              data-tip={isBookmarked(address()) ? "홈에서 제거" : "홈에 고정"}
              data-on={isBookmarked(address()) ? "yes" : undefined}
              disabled={!address()}
              onClick={toggleStar}>
              <Star aria-hidden="true" />
            </button>
          </div>
        </Show>
      </div>
      <Show when={active()?.id} keyed fallback={<ViewBody id="" shown={false} running={false} timeline={timeline} previews={previews} />}>{id =>
        <ViewBody id={id} shown={props.shown} running={props.shown} timeline={timeline} previews={previews} onAddWorkspace={props.onAddWorkspace} />}
      </Show>
    </aside>
    <Show when={props.compact && props.shown && listing()}>
      <section class={css.switcher} data-gesture="" aria-label="열린 탭">
        <header class={css.switcherBar}>
          <strong>탭 {previews.tabs().length}개</strong>
          <Show when={previews.undoable()}>{count =>
            <button type="button" class={css.undo} aria-label={`닫은 탭 되돌리기, ${count()}번 가능`} onClick={previews.undrop}>
              <Undo2 aria-hidden="true" />실행 취소 {count()}
            </button>}
          </Show>
          <button type="button" class={css.tool} aria-label="새 탭" onClick={openBlank}><Plus aria-hidden="true" /></button>
          <button type="button" class={`${css.back} ${css.strong}`} aria-label="돌아가기" onClick={back}>
            <ArrowLeft aria-hidden="true" />
          </button>
        </header>
        <ul ref={el => tabZone(el, "y")} class={css.cards}>
          <For each={ids()}>{id => {
            const view = () => viewOf(id)?.view ?? BLANK;
            return <li class={css.card} data-drag-id={id} data-active={id === previews.active()?.id ? "yes" : undefined}
              onTouchStart={e => beginSwipe(e, id, e.currentTarget)} onTouchMove={e => swipe?.move(e)}
              onTouchEnd={endSwipe} onTouchCancel={endSwipe}>
              <Show when={operable(view())}>{name => <PluginButton name={name()} />}</Show>
              <button type="button" class={css.cardOpen} onPointerDown={e => dragTab(e, id)} onClick={() => pick(id)}>
                <Show when={!operable(view())}><ViewIcon view={view()} /></Show>
                <span class={css.cardText}>
                  <strong>{titleOf(view())}</strong>
                  <small>{addressOf(view()) || (view().kind === "folder" ? "내 PC" : "주소 없음")}</small>
                </span>
              </button>
              <Show when={addressOf(view())}>{addr =>
                <button type="button" class={css.tool}
                  aria-label={isBookmarked(addr()) ? `${titleOf(view())} 홈에서 제거` : `${titleOf(view())} 홈에 고정`}
                  data-on={isBookmarked(addr()) ? "yes" : undefined}
                  onClick={() => {
                    const current = view();
                    const target = addressOf(current);
                    if (target) void toggleBookmark({ title: titleOf(current), address: target });
                  }}>
                  <Star aria-hidden="true" />
                </button>}
              </Show>
              <button type="button" class={css.tool} aria-label={titleOf(view()) + " 닫기"} onClick={() => previews.drop(id)}>
                <X aria-hidden="true" />
              </button>
            </li>;
          }}</For>
        </ul>
      </section>
    </Show>
  </>;
}
