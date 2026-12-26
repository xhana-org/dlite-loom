import { createEffect, createMemo, createSignal, For, onSettled, Show } from "solid-js";
import { gitTimeline, type TimelineEntry } from "../../../services/git";
import { Diff } from "../../../shared/components/Diff";
import { asProblem, CHANGE, problemText } from "../../../shared/gitFormat";
import { TimelineWindow } from "../state/timelineWindow";
import * as css from "./DiffTimeline.css";

/** One subscription for each place that shows changes, going on while its pane is folded. */
export function createTimeline(source: () => string | null) {
  const folder = createMemo(source);
  const [entries, setEntries] = createSignal<TimelineEntry[]>([]);
  const [status, setStatus] = createSignal("");
  const [gap, setGap] = createSignal(false);
  const [trimmed, setTrimmed] = createSignal(false);
  const [initial, setInitial] = createSignal(0);
  let history = new TimelineWindow();
  let refresh = () => {};
  createEffect(folder, path => {
    history = new TimelineWindow();
    setEntries(() => []);
    setGap(() => false);
    setTrimmed(() => false);
    setInitial(() => 0);
    setStatus(() => path ? "작업 폴더 확인 중…" : "작업 폴더가 없어요.");
    if (!path) return;
    const client = crypto.getRandomValues(new Uint32Array(4)).join("-");
    let stopped = false, busy = false, timer = 0, cursor = 0;
    const close = () => void gitTimeline(path, client, cursor, true).catch(() => {});
    async function poll() {
      if (busy || stopped) return;
      busy = true;
      clearTimeout(timer);
      let delay = 650;
      try {
        const page = await gitTimeline(path!, client, cursor);
        if (stopped) return;
        setStatus(() => page.ready ? "" : "작업 폴더 확인 중…");
        if (page.gap) setGap(() => true);
        setInitial(() => page.initial);
        cursor = page.after;
        if (page.more) delay = 50;
        if (page.entries.length) {
          history.append(page.entries);
          if (history.trimmed) setTrimmed(() => true);
          const next = history.live;
          setEntries(() => next);
        }
      } catch (e) {
        if (stopped) return;
        const p = asProblem(e);
        setStatus(() => e === "OFFLINE" ? "연결을 기다리는 중…" :
          e === "DENIED" ? "변경 내역을 볼 권한이 없어요." :
          p.code === "GIT_WATCH_LIMIT" ? "열린 변경 내역 탭이 너무 많아요." : problemText(p));
        delay = 5000;
      } finally {
        busy = false;
        if (stopped) close();
        else timer = window.setTimeout(poll, delay);
      }
    }
    refresh = () => void poll();
    void poll();
    return () => {
      stopped = true;
      clearTimeout(timer);
      refresh = () => {};
      if (!busy) close();
    };
  });
  return { entries, status, gap, trimmed, initial, get history() { return history; }, refresh: () => refresh() };
}

export type Timeline = ReturnType<typeof createTimeline>;

const clock = new Intl.DateTimeFormat("ko-KR", {hourCycle:"h23", hour:"2-digit", minute:"2-digit", second:"2-digit"});

export function DiffTimeline(props: {timeline: Timeline}) {
  const feed = props.timeline;
  let viewport!: HTMLDivElement, content!: HTMLDivElement;
  // Hold a single bounded snapshot while reading. Eviction cannot move the visible rows.
  const [held, setHeld] = createSignal<TimelineEntry[] | null>(feed.history.held);
  const shown = createMemo(() => held() ?? feed.entries());
  function bottom() {
    feed.history.follow(viewport);
  }
  function resume() {
    feed.history.held = null;
    setHeld(() => null);
    requestAnimationFrame(bottom);
  }
  function scroll() {
    const history = feed.history;
    const previous = history.held;
    history.scroll(viewport, shown());
    if (previous && !history.held) resume();
    else if (!previous && history.held) setHeld(() => history.held);
  }
  onSettled(() => {
    const observer = new ResizeObserver(bottom);
    observer.observe(content);
    observer.observe(viewport);
    if (feed.history.held) viewport.scrollTop = feed.history.top;
    else bottom();
    return () => observer.disconnect();
  });
  createEffect(feed.entries, list => {
    if (!list.length) resume();
    const frame = requestAnimationFrame(bottom);
    return () => cancelAnimationFrame(frame);
  });

  return <section class={css.timeline} aria-label="실시간 변경 내역">
    <div class={css.bar}>
      <span>{feed.status() || "실시간 변경 내역"}</span>
      <Show when={held()}>
        <button type="button" class={css.latest} onClick={resume}>
          {held()?.at(-1) !== feed.entries().at(-1) ? "새 변경 보기 ↓" : "최신으로 ↓"}
        </button>
      </Show>
    </div>
    <div ref={viewport} class={css.viewport} data-text-region="" onScroll={scroll} tabindex={0}>
      <div ref={content}>
        <Show when={feed.initial()}>
          <p class={css.note}>시작 전 변경 파일 {feed.initial()}개는 Git 화면에서 볼 수 있어요.</p>
        </Show>
        <For each={shown()} fallback={<Show when={!feed.status()}>
          <p class={css.note}>파일을 저장하면 변경된 줄이 여기에 쌓입니다.</p>
        </Show>}>{row =>
          <article>
            <header class={css.file}>
              <time>{clock.format(row.time)}</time>
              <strong class={css.path} title={row.path}>{row.path}</strong>
              <span>{CHANGE[row.change][1]}</span>
            </header>
            <Show when={row.patch} fallback={<p class={css.note}>파일이 크거나 텍스트를 비교할 수 없어요.</p>}>
              {patch => <Diff patch={patch()} path={row.path} split={false}/>}
            </Show>
          </article>}
        </For>
      </div>
    </div>
    <Show when={feed.gap() || feed.trimmed()}><div class={css.note}>{feed.gap()
      ? "일부 변경을 놓쳤을 수 있어요. Git 화면에서 확인하세요." : "최근 변경 내역만 표시합니다."}</div></Show>
  </section>;
}
