import ChevronRight from "@lucide/solid/icons/chevron-right";
import Eraser from "@lucide/solid/icons/eraser";
import FileDiff from "@lucide/solid/icons/file-diff";
import { createEffect, createMemo, createSignal, For, onSettled, Show } from "solid-js";
import { editLines } from "../../../services/files";
import { gitTimeline, type GitPatch, type TimelineEntry } from "../../../services/git";
import { can } from "../../../services/host";
import { Diff } from "../../../shared/components/Diff";
import { asProblem, CHANGE, problemText } from "../../../shared/gitFormat";
import { openRows, TimelineWindow } from "../state/timelineWindow";
import * as css from "./DiffTimeline.css";

interface SharedFeed {
  entries: () => TimelineEntry[];
  status: () => string;
  /** How many times changes may have been missed. */
  gaps: () => number;
  initial: () => number;
  /** The repository the entries' paths start at; empty until the first page. */
  root: () => string;
  refresh: () => void;
  /** Polls while at least one view holds the feed; the result lets go. */
  hold: () => () => void;
}

/** One polling subscription per folder, shared across every RT Diff view watching that folder. */
const sharedFeeds = new Map<string, SharedFeed>();

/** The folder's feed, idle until a view holds it, so a memo can look it up. */
function feedOf(path: string): SharedFeed {
  const existing = sharedFeeds.get(path);
  if (existing) return existing;
  const [entries, setEntries] = createSignal<TimelineEntry[]>([]);
  const [status, setStatus] = createSignal("작업 폴더 확인 중…");
  const [gaps, setGaps] = createSignal(0);
  const [initial, setInitial] = createSignal(0);
  const [root, setRoot] = createSignal("");
  const window_ = new TimelineWindow();
  let refs = 0;
  let poll = () => {};

  /** One polling run under its own client ID, so a late answer of a stopped run changes nothing. */
  function start() {
    const client = crypto.getRandomValues(new Uint32Array(4)).join("-");
    let stopped = false, busy = false, timer = 0, cursor = 0, lost: number | null = null;
    const close = () => void gitTimeline(path, client, cursor, true).catch(() => {});

    async function run() {
      if (busy || stopped) return;
      busy = true;
      clearTimeout(timer);
      let delay = 650;
      try {
        const page = await gitTimeline(path, client, cursor);
        if (stopped) return;
        setStatus(() => page.ready ? "" : "작업 폴더 확인 중…");
        if (page.gap || lost !== null && page.lost > lost) setGaps(n => n + 1);
        lost = page.lost;
        setInitial(() => page.initial);
        setRoot(() => page.root);
        cursor = page.after;
        if (page.more) delay = 50;
        if (page.entries.length) {
          window_.append(page.entries);
          const next = window_.live;
          setEntries(() => next);
        }
      } catch (e) {
        if (stopped) return;
        const p = asProblem(e);
        setStatus(() => e === "OFFLINE" ? "연결을 기다리는 중…" :
          e === "DENIED" ? "RT Diff를 볼 권한이 없어요." :
          p.code === "GIT_WATCH_LIMIT" ? "열린 RT Diff 탭이 너무 많아요." : problemText(p));
        delay = 5000;
      } finally {
        busy = false;
        if (stopped) close();
        else timer = window.setTimeout(run, delay);
      }
    }
    poll = () => void run();
    poll();
    return () => {
      stopped = true;
      clearTimeout(timer);
      if (!busy) close();
    };
  }

  let stop = () => {};
  const feed: SharedFeed = {
    entries,
    status,
    gaps,
    initial,
    root,
    refresh: () => poll(),
    hold() {
      // Another view may have let go in this same flush: polling starts again.
      if (refs++ === 0) { sharedFeeds.set(path, feed); stop = start(); }
      return () => {
        if (--refs > 0) return;
        if (sharedFeeds.get(path) === feed) sharedFeeds.delete(path);
        stop();
      };
    },
  };
  sharedFeeds.set(path, feed);
  return feed;
}

/** One view's handle onto the folder's shared timeline feed, with its own scroll hold and Clear mark. */
export function createTimeline(source: () => string | null) {
  const folder = createMemo(source, { name: "DiffTimeline.folder" });
  /** Computed with the folder, so its name never shows beside another folder's status (UI 4-7). */
  const feed = createMemo(() => {
    const path = folder();
    return path ? feedOf(path) : null;
  }, { name: "DiffTimeline.feed" });
  /** Set by Clear; another folder starts from nothing cleared. */
  const [clearedAfter, setClearedAfter] = createSignal<number>(() => { folder(); return 0; }, { name: "DiffTimeline.clearedAfter" });
  const [clearedGaps, setClearedGaps] = createSignal<number>(() => { folder(); return 0; }, { name: "DiffTimeline.clearedGaps" });
  let history = new TimelineWindow();

  createEffect(feed, shared => {
    history = new TimelineWindow();
    return shared?.hold();
  });

  const entries = createMemo(() => {
    const list = feed()?.entries() ?? [];
    const cut = clearedAfter();
    return cut ? list.filter(e => e.id > cut) : list;
  }, { name: "DiffTimeline.entries" });
  const status = () => !folder() ? "작업 폴더가 없어요." : feed()?.status() ?? "";
  const gap = () => (feed()?.gaps() ?? 0) > clearedGaps();
  const initial = () => feed()?.initial() ?? 0;
  const root = () => feed()?.root() ?? "";

  function clear() {
    const last = feed()?.entries().at(-1)?.id;
    if (last !== undefined) setClearedAfter(() => last);
    const seen = feed()?.gaps() ?? 0;
    setClearedGaps(() => seen);
    history = new TimelineWindow();
  }
  return { folder, entries, status, gap, initial, root, get history() { return history; }, refresh: () => feed()?.refresh(), clear };
}

export type Timeline = ReturnType<typeof createTimeline>;

const clock = new Intl.DateTimeFormat("ko-KR", {hourCycle:"h23", hour:"2-digit", minute:"2-digit", second:"2-digit"});
const rootName = (path: string | null) => path ? path.replace(/[\\/]+$/, "").split(/[\\/]/).pop() || path : null;

/** Counts added and removed diff lines in a structured git patch. */
function patchStats(patch: GitPatch | null | undefined): { added: number; removed: number } {
  if (!patch) return { added: 0, removed: 0 };
  let added = 0, removed = 0;
  for (const hunk of patch.hunks) {
    for (const line of hunk.lines) {
      if (line.kind === "added") added++;
      else if (line.kind === "removed") removed++;
    }
  }
  return { added, removed };
}

export function DiffTimeline(props: {timeline: Timeline; shown: boolean}) {
  const feed = props.timeline;
  let viewport!: HTMLDivElement, content!: HTMLDivElement;
  // Hold a single bounded snapshot while reading. Eviction cannot move the visible rows.
  const [held, setHeld] = createSignal<TimelineEntry[] | null>(feed.history.held);
  /** Out of sight the rows stay as they are, so nothing new is drawn or highlighted until it is seen. */
  const shown = createMemo<TimelineEntry[]>(last => props.shown ? held() ?? feed.entries() : last ?? [], { name: "DiffTimeline.shown" });
  const opened = createMemo(() => openRows(shown()), { name: "DiffTimeline.opened" });
  const totals = createMemo(() => {
    let added = 0, removed = 0;
    for (const row of shown()) {
      const s = patchStats(row.patch);
      added += s.added;
      removed += s.removed;
    }
    return { added, removed };
  }, { name: "DiffTimeline.totals" });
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
  /** Before a row opens or folds: an opened one is read where it is, a folded one keeps its header in view. */
  function settle(row: HTMLElement, opening: boolean) {
    if (opening) {
      const history = feed.history;
      history.top = viewport.scrollTop;
      history.held ??= shown();
      setHeld(() => history.held);
      return;
    }
    const over = viewport.getBoundingClientRect().top - row.getBoundingClientRect().top;
    if (over > 0) viewport.scrollTop -= over;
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

  const live = () => !feed.status();
  const folderName = () => rootName(feed.folder());

  return <section class={css.timeline} aria-label="RT Diff">
    <div class={css.bar}>
      <div class={css.barTitle}>
        <span class={css.dot} data-live={live() ? "yes" : undefined} aria-hidden="true" />
        <strong class={css.name}>RT Diff</strong>
        <span class={css.status} title={feed.folder() ?? undefined}>
          {feed.status() || (folderName() ? `${folderName()} · 실시간 감지 중…` : "실시간 감지 중…")}
        </span>
      </div>
      <Show when={shown().length}>
        <div class={css.barRight}>
          <span class={css.count}>{shown().length}건</span>
          <Show when={totals().added || totals().removed}>
            <span class={css.stats}>
              <Show when={totals().added}><span class={css.added}>+{totals().added}</span></Show>
              <Show when={totals().removed}><span class={css.removed}>-{totals().removed}</span></Show>
            </span>
          </Show>
        </div>
      </Show>
    </div>
    <div class={css.stage}>
      <div ref={viewport} class={css.viewport} data-text-region="" onScroll={scroll} tabindex={0}>
        <div ref={content} class={css.content} data-empty={!shown().length ? "yes" : undefined}>
          <For each={shown()} fallback={
            <div class={css.empty}>
              <div class={css.heroIcon} aria-hidden="true"><FileDiff /></div>
              <strong class={css.heroTitle}>RT Diff</strong>
              <Show when={feed.folder()}>{path => <code class={css.heroPath}>{path()}</code>}</Show>
              <p class={css.heroDesc}>파일 변경을 실시간으로 추적합니다.</p>
              <Show when={feed.initial()}>
                <p class={css.initialNote}>시작 전 변경 파일 {feed.initial()}개는 Git 화면에서 볼 수 있어요.</p>
              </Show>
            </div>
          }>{row => {
            const stats = patchStats(row.patch);
            let article!: HTMLElement;
            /** The user's own choice; none: open while it is among the newest. */
            const [picked, setPicked] = createSignal<boolean | null>(null);
            const open = createMemo(() => picked() ?? opened().has(row), { name: "DiffTimeline.open" });
            function toggle() {
              const next = !open();
              settle(article, next);
              setPicked(() => next);
            }
            return <article ref={article} class={css.entry}>
              <button type="button" class={css.file} aria-expanded={open() ? "true" : "false"} onClick={toggle}>
                <ChevronRight class={css.chevron} aria-hidden="true" />
                <time class={css.time}>{clock.format(row.time)}</time>
                <strong class={css.path} title={row.path}>{row.path}</strong>
                <Show when={stats.added || stats.removed}>
                  <span class={css.stats}>
                    <Show when={stats.added}><span class={css.added}>+{stats.added}</span></Show>
                    <Show when={stats.removed}><span class={css.removed}>-{stats.removed}</span></Show>
                  </span>
                </Show>
                <span class={css.change}>{CHANGE[row.change][1]}</span>
              </button>
              <Show when={open()}>
                <Show when={row.patch} fallback={<p class={css.note}>파일이 크거나 텍스트를 비교할 수 없어요.</p>}>
                  {patch => <Diff patch={patch()} path={row.path}
                    edit={feed.root() && can("manage") ? (line, old, next) => editLines(`${feed.root()}/${row.path}`, line, old, next) : undefined} />}
                </Show>
              </Show>
            </article>;
          }}</For>
        </div>
      </div>
      <Show when={held()}>
        <button type="button" class={css.latest} onClick={resume}>
          {held()?.at(-1) !== feed.entries().at(-1) ? "새 변경 보기 ↓" : "최신으로 ↓"}
        </button>
      </Show>
      <Show when={shown().length || feed.gap()}>
        <button type="button" class={css.clear} aria-label="타임라인 비우기" data-tip="타임라인 비우기"
          onClick={() => { feed.clear(); resume(); }}>
          <Eraser aria-hidden="true" />
          <span>Clear</span>
        </button>
      </Show>
    </div>
    <Show when={feed.gap()}><div class={css.note}>변경이 한꺼번에 많아 일부를 건너뛰었을 수 있어요. Git 화면에서 확인하세요.</div></Show>
  </section>;
}
