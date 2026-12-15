import { createEffect, For, onSettled, Show } from "solid-js";
import { animation as timing } from "../../../shared/tokens/theme.css";
import { readActivity } from "../../../services/terminal";
import { openMenu } from "../../../shared/interactions/contextMenu";
import { buildTerminalMenu } from "../../../shared/interactions/menus";
import { shouldReduceMotion } from "../../../shared/state/settings";
import { activityLabels } from "../labels";
import { entryKey } from "../session/chatHistory";
import { useTerminal } from "../session/terminalContext";
import { Composer } from "./Composer";
import { Message } from "./Message";
import * as css from "./ChatView.css";

export function ChatView() {
  const session = useTerminal();
  let feed!: HTMLDivElement;

  const folds = new Map<HTMLDetailsElement, Animation>();
  let foldRevision = 0;
  let pinned = true;

  const atEnd = () => feed.scrollHeight - feed.scrollTop - feed.clientHeight < 32;

  function releaseFold(details: HTMLDetailsElement) {
    folds.get(details)?.cancel();
    folds.delete(details);
  }

  function animateFold(details: HTMLDetailsElement, opening: boolean) {
    const summary = details.querySelector("summary")!;
    const body = details.lastElementChild as HTMLElement;
    const start = details.getBoundingClientRect().height;
    folds.get(details)?.cancel();
    folds.delete(details);
    delete details.dataset.closing;
    if (!start || shouldReduceMotion()) {
      details.open = opening;
      return;
    }
    foldRevision++;
    // Keep the summary in normal flow and measure the child independently.
    details.style.height = start + "px";
    details.open = true;
    const collapsed = summary.getBoundingClientRect().height;
    const target = opening ? collapsed + body.offsetHeight + parseFloat(getComputedStyle(body).marginTop) : collapsed;
    if (!opening) details.dataset.closing = "true";
    const animation = details.animate(
      [{ height: start + "px" }, { height: target + "px" }],
      { ...timing.expand, fill: "both" },
    );
    folds.set(details, animation);
    animation.onfinish = () => {
      if (folds.get(details) !== animation) return;
      details.open = opening;
      details.style.removeProperty("height");
      delete details.dataset.closing;
      folds.delete(details);
      animation.cancel();
    };
  }

  function toggleDetails(e: MouseEvent) {
    const summary = e.target instanceof Element ? e.target.closest("summary") : null;
    const details = summary?.parentElement;
    // The calls' own result folds open as plain details.
    if (e.defaultPrevented || !(details instanceof HTMLDetailsElement) || details.closest("[data-calls]")) return;
    e.preventDefault();
    animateFold(details, details.dataset.closing === "true" || !details.open);
  }

  /** Shows or hides, under a note, the tool calls its turn made as the agent logged them.
   * False when there are none to show. */
  async function showCalls(article: Element | null) {
    const id = (article as HTMLElement | null)?.dataset.entry;
    const owner = (article as HTMLElement | null)?.dataset.owner;
    if (!article || owner === undefined || !id) return false;
    if (session.shownCalls().has(id)) {
      session.setShownCalls(map => {
        const next = new Map(map);
        next.delete(id);
        return next;
      });
      return true;
    }
    const calls = await readActivity(session.tab(), Number(owner)).catch(() => null);
    if (!calls?.length) return false;
    session.setShownCalls(map => new Map(map).set(id, calls));
    return true;
  }

  function clickChat(e: MouseEvent) {
    const snapshot = session.chatFrame();
    if (snapshot?.mouse_start == null || e.shiftKey || e.button !== 0 || !e.detail) return;
    const span = e.target instanceof Element ? e.target.closest<HTMLElement>("[data-run]") : null;
    if (!span || span.closest("summary") || !feed.contains(span) || span.closest("[data-frozen]")) return;
    const index = Number(span.closest<HTMLElement>("[data-source-row]")?.dataset.sourceRow);
    const row = snapshot.rows[index];
    const y = index - snapshot.mouse_start + 1;
    if (!row || y < 1 || y > session.size().rows) return;

    // Locate the actual glyph, including wrapped proportional text and wide characters.
    const range = document.createRange();
    const walker = document.createTreeWalker(span, NodeFilter.SHOW_TEXT);
    let offset = row.runs.slice(0, Number(span.dataset.run)).reduce((n, r) => n + r.text.length, 0);
    for (let node = walker.nextNode(); node; node = walker.nextNode()) {
      let at = 0;
      for (const glyph of node.textContent ?? "") {
        range.setStart(node, at);
        at += glyph.length;
        range.setEnd(node, at);
        const rect = range.getBoundingClientRect();
        if (e.clientX >= rect.left && e.clientX < rect.right && e.clientY >= rect.top && e.clientY < rect.bottom) {
          void session.write({ ChatClick: { y, offset, text: row.runs.map(r => r.text).join("") } });
          return;
        }
        offset += glyph.length;
      }
    }
  }

  function activate(e: MouseEvent | KeyboardEvent) {
    const target = e.target instanceof Element ? e.target.closest<HTMLElement>("[data-link]")?.dataset.link : null;
    if (e instanceof KeyboardEvent && e.key !== "Enter") return;
    if (e instanceof MouseEvent && window.getSelection()?.toString()) return;
    if (target) {
      e.preventDefault();
      e.stopPropagation();
      void session.openLink(target);
      return;
    }
    if (!(e instanceof MouseEvent)) return;
    // A note is the agent's one-line summary of what it did ("Read 1 file"). It opens with the
    // calls the agent logged; without a log, the agent is asked to show what it covers: by a
    // click where it takes clicks, otherwise with its details key.
    const note = e.target instanceof Element ? e.target.closest("article[data-kind=note]") : null;
    if (e.target instanceof Element && e.target.closest("[data-calls]")) return;
    if (!note || e.button !== 0 || e.shiftKey) {
      clickChat(e);
      return;
    }
    void showCalls(note).then(shown => {
      if (shown || note.closest("[data-frozen]")) return;
      if (session.chatFrame()?.mouse_start != null) clickChat(e);
      else void session.write("Expand");
    });
  }

  function outputMenu(e: MouseEvent) {
    const t = e.target;
    if (t instanceof HTMLTextAreaElement || t instanceof HTMLInputElement) return;
    const sel = window.getSelection();
    const selectedText = sel && !sel.isCollapsed && feed.contains(sel.anchorNode) && feed.contains(sel.focusNode)
      ? sel.toString() : "";
    if (openMenu(e.clientX, e.clientY, buildTerminalMenu({ selectedText, body: feed }))) e.preventDefault();
  }

  // Keep the feed pinned to the bottom as new chat frames arrive, unless a fold is animating.
  createEffect(() => [session.chatFrame(), session.contentFrame()] as const, () => {
    if (!session.chat() || !pinned || folds.size) return;
    const revision = foldRevision;
    requestAnimationFrame(() => {
      if (feed.clientHeight && revision === foldRevision && !folds.size) {
        feed.scrollTop = feed.scrollHeight;
      }
    });
  });

  createEffect(session.chatScrollSeq, seq => {
    if (seq) feed.scrollTop = feed.scrollHeight;
  });

  createEffect(session.chat, isChat => {
    if (isChat && pinned) requestAnimationFrame(() => { feed.scrollTop = feed.scrollHeight; });
  });

  onSettled(() => {
    // Handle links before a native details/summary toggles or the terminal takes focus.
    feed.addEventListener("click", activate, true);
    feed.addEventListener("keydown", activate, true);
    feed.addEventListener("click", toggleDetails);

    const noteEnd = () => { pinned = atEnd(); };
    let lastHeight = 0;
    // A pane showing its last line keeps showing it when it gets shorter: a phone's keyboard
    // opening under the composer would otherwise hide the end until scrolled to.
    const shrink = new ResizeObserver(() => {
      const was = lastHeight;
      lastHeight = feed.clientHeight;
      if (feed.clientHeight < was && pinned) feed.scrollTop = feed.scrollHeight;
    });
    feed.addEventListener("scroll", noteEnd, { passive: true });
    shrink.observe(feed);

    return () => {
      feed.removeEventListener("click", activate, true);
      feed.removeEventListener("keydown", activate, true);
      feed.removeEventListener("click", toggleDetails);
      feed.removeEventListener("scroll", noteEnd);
      shrink.disconnect();
      for (const animation of folds.values()) animation.cancel();
      folds.clear();
    };
  });

  const activity = () => session.chatFrame()?.activity;

  return <div class={css.chatPage} inert={!session.chat()} aria-hidden={session.chat() ? "false" : "true"}
    data-preparing={session.preparing() ? "yes" : undefined} data-centered={session.centered() ? "yes" : undefined}>
    <div class={css.feed} ref={feed} hidden={session.centered()} onContextMenu={outputMenu}>
      <For each={session.archived()} keyed={turn => turn.id}>{turn =>
        <For each={turn().entries} keyed={false}>{(entry, i) =>
          <div data-frozen class={css.frozen}>
            <Message columns={session.size().cols} block={{
              start: 0, end: entry().rows.length, heading_end: entry().heading, percent: null,
              entry: entry().kind, submission: entry().input?.text ?? null, turn: entry().turn, owner: turn().seq, kind: entry().shape,
            }} rows={entry().rows}
              id={entryKey(turn().seq, i)} calls={session.shownCalls().get(entryKey(turn().seq, i))} releaseFold={releaseFold} />
          </div>}
        </For>}
      </For>
      <For each={session.conversation()} keyed={b => b.id}>{block =>
        <Message columns={session.size().cols} block={block()} rows={session.contentFrame()!.rows} id={block().id}
          calls={session.shownCalls().get(block().id)} releaseFold={releaseFold} />}
      </For>
      <Show when={session.unsent()[0]}>{text =>
        <div>
          <article data-kind="input" class={css.outgoing}>{text()}</article>
          <div class={css.delivery}>
            <button disabled={!session.live() || session.agent.starting() || session.state() === "choice"}
              onClick={() => void session.submitText(text(), true)}>다시 보내기</button>
            <button onClick={() => {
              session.appendDraft(text());
              session.dismissUnsent();
            }}>수정</button>
            <button onClick={session.dismissUnsent}>닫기</button>
          </div>
        </div>}
      </Show>
    </div>
    {/* The session's state floats over the feed's bottom-right corner instead of taking a row. */}
    <Show when={!session.preparing()}>
      <div class={css.statusDock}>
        <div class={css.status}>
          <span role="status" data-active={session.state() === "progress" ? "yes" : "no"}>
            {session.live() ? activityLabels[session.state()] : session.status()}
            {activity()?.percent != null && !session.activityLine() ? " · " + activity()!.percent + "%" : ""}
          </span>
          <Show when={session.live() && session.activityLine()}>
            <span class={css.current} data-tip={session.activityLine()}>{session.activityLine()}</span>
          </Show>
          <Show when={session.elapsed() !== null && session.live()}>
            <span>전송 후 {Math.floor(session.elapsed()! / 60)}분 {session.elapsed()! % 60}초</span>
          </Show>
        </div>
      </div>
    </Show>
    <Composer />
  </div>;
}
