import CaseSensitive from "@lucide/solid/icons/case-sensitive";
import Check from "@lucide/solid/icons/check";
import ChevronRight from "@lucide/solid/icons/chevron-right";
import EyeOff from "@lucide/solid/icons/eye-off";
import Pause from "@lucide/solid/icons/pause";
import RegexIcon from "@lucide/solid/icons/regex";
import Replace from "@lucide/solid/icons/replace";
import ReplaceAll from "@lucide/solid/icons/replace-all";
import { createEffect, createMemo, createSignal, For, onCleanup, Show } from "solid-js";
import {
  cancelSearch,
  replaceFiles,
  searchFiles,
  type SearchFileMatch,
  type SearchResult,
} from "../../../services/files";
import { FileIcon } from "../../../shared/components/FileIcon";
import { dragSource } from "../../../shared/interactions/drag";
import type { DiffCounts } from "../../../shared/state/gitOverviews";
import * as css from "./FolderSearch.css";

let nextSearchId = 0;

const INITIAL_FILE_LIMIT = 30;
const FILE_LIMIT_STEP = 30;
const INITIAL_ROW_BUDGET = 80;
const ROW_BUDGET_STEP = 80;
const LOAD_AHEAD_PX = 280;

interface SearchOpts { path: string; q: string; regex: boolean; cs: boolean; gitignore: boolean }

function dirOf(rel: string): string {
  const slash = rel.lastIndexOf("/");
  return slash === -1 ? "" : rel.slice(0, slash);
}

function splitNameSegments(
  name: string,
  spans: readonly [number, number][] | undefined,
): { text: string; hit: boolean }[] {
  if (!spans || spans.length === 0) return [{ text: name, hit: false }];
  const out: { text: string; hit: boolean }[] = [];
  let pos = 0;
  for (const [start, end] of spans) {
    if (start < pos || end <= start || end > name.length) continue;
    if (start > pos) out.push({ text: name.slice(pos, start), hit: false });
    out.push({ text: name.slice(start, end), hit: true });
    pos = end;
  }
  if (pos < name.length) out.push({ text: name.slice(pos), hit: false });
  return out.length > 0 ? out : [{ text: name, hit: false }];
}

function errorLabel(err: unknown): string {
  const code = String(err ?? "");
  if (code === "REGEX") return "정규식 문법이 올바르지 않습니다.";
  if (code === "PATH") return "검색할 수 없는 경로입니다.";
  if (code === "WRITE") return "일부 파일에 쓸 수 없습니다.";
  return "검색 중 오류가 발생했습니다.";
}

/** VS Code-style in-directory search & replace panel that replaces the FolderView tree body. */
export function FolderSearch(props: {
  rootPath: string;
  statsOf: (entryPath: string) => DiffCounts | undefined;
  onOpenFile: (path: string, line?: number) => void;
  onFileContextMenu: (x: number, y: number, path: string, name: string) => void;
  onReplaced: (changedFiles: string[]) => void;
  onClose: () => void;
}) {
  const [query, setQuery] = createSignal("");
  const [replacement, setReplacement] = createSignal("");
  const [showReplace, setShowReplace] = createSignal(false);
  const [caseSensitive, setCaseSensitive] = createSignal(false);
  const [useRegex, setUseRegex] = createSignal(false);
  const [respectGitignore, setRespectGitignore] = createSignal(true);

  const [result, setResult] = createSignal<SearchResult | null>(null);
  /** The query and options `result` was found with; replace acts on that result only. */
  const [resultOpts, setResultOpts] = createSignal<SearchOpts | null>(null);
  const [busy, setBusy] = createSignal(false);
  const [replacing, setReplacing] = createSignal(false);
  const [error, setError] = createSignal("");
  const [notice, setNotice] = createSignal("");
  const [collapsed, setCollapsed] = createSignal<ReadonlySet<string>>(new Set());
  const [fileLimit, setFileLimit] = createSignal(INITIAL_FILE_LIMIT);
  const [rowBudget, setRowBudget] = createSignal(INITIAL_ROW_BUDGET);

  const searchId = `fs-${++nextSearchId}`;
  let resultsEl: HTMLDivElement | undefined;
  let sentinelEl: HTMLDivElement | undefined;
  let observer: IntersectionObserver | undefined;
  let fillRaf: number | undefined;
  let focusRaf: number | undefined;
  let seq = 0;
  let timer: ReturnType<typeof setTimeout> | undefined;
  let composing = false;
  let hasMatches = false;
  let inFlight = false;

  function resetPagination() {
    setFileLimit(() => INITIAL_FILE_LIMIT);
    setRowBudget(() => INITIAL_ROW_BUDGET);
    if (resultsEl) resultsEl.scrollTop = 0;
  }

  function loadMore() {
    setFileLimit(n => n + FILE_LIMIT_STEP);
    setRowBudget(n => n + ROW_BUDGET_STEP);
  }

  onCleanup(() => {
    seq++;
    if (timer !== undefined) clearTimeout(timer);
    if (fillRaf !== undefined) cancelAnimationFrame(fillRaf);
    if (focusRaf !== undefined) cancelAnimationFrame(focusRaf);
    observer?.disconnect();
    observer = undefined;
    if (inFlight) {
      inFlight = false;
      void cancelSearch(searchId).catch(() => {});
    }
  });

  function stopSearch() {
    if (timer !== undefined) {
      clearTimeout(timer);
      timer = undefined;
    }
    if (inFlight) {
      void cancelSearch(searchId).catch(() => {});
    }
  }

  async function executeSearch(opts: SearchOpts) {
    const mine = ++seq;
    if (!opts.q) {
      if (inFlight) {
        inFlight = false;
        void cancelSearch(searchId).catch(() => {});
      }
      hasMatches = false;
      setResult(() => null);
      setError(() => "");
      setBusy(() => false);
      return;
    }
    inFlight = true;
    setBusy(() => true);
    setError(() => "");
    try {
      const res = await searchFiles({
        id: searchId,
        path: opts.path,
        query: opts.q,
        regex: opts.regex,
        caseSensitive: opts.cs,
        respectGitignore: opts.gitignore,
      });
      if (mine !== seq) return;
      inFlight = false;
      // Keep previous hits while an IME is mid-composition (e.g. '선' -> '선ㅌ' -> '선택').
      if (composing && res.files.length === 0 && hasMatches) return;
      hasMatches = res.files.length > 0;
      resetPagination();
      setResultOpts(() => opts);
      setResult(() => res);
    } catch (e) {
      if (mine !== seq) return;
      inFlight = false;
      hasMatches = false;
      setResult(() => null);
      setError(() => errorLabel(e));
    } finally {
      if (mine === seq) {
        inFlight = false;
        setBusy(() => false);
      }
    }
  }

  // Debounced reactive search whenever query, options, or current folder changes.
  createEffect(
    () => ({
      path: props.rootPath,
      q: query(),
      regex: useRegex(),
      cs: caseSensitive(),
      gitignore: respectGitignore(),
    }),
    (opts, prev) => {
      if (timer !== undefined) {
        clearTimeout(timer);
        timer = undefined;
      }
      if (!opts.q) {
        seq++;
        if (inFlight) {
          inFlight = false;
          void cancelSearch(searchId).catch(() => {});
        }
        hasMatches = false;
        setResult(() => null);
        setError(() => "");
        setBusy(() => false);
        return;
      }
      if (inFlight) {
        // Cancel any previous backend scan immediately when query or options change.
        void cancelSearch(searchId).catch(() => {});
      }
      const queryOnlyChanged = prev !== undefined
        && prev.path === opts.path
        && prev.regex === opts.regex
        && prev.cs === opts.cs
        && prev.gitignore === opts.gitignore
        && prev.q !== opts.q;
      if (queryOnlyChanged) {
        const delay = opts.q.length <= 1 ? 260 : 140;
        timer = setTimeout(() => {
          timer = undefined;
          void executeSearch(opts);
        }, delay);
      } else {
        void executeSearch(opts);
      }
    },
  );

  function triggerImmediateSearch() {
    if (timer !== undefined) {
      clearTimeout(timer);
      timer = undefined;
    }
    void executeSearch({
      path: props.rootPath,
      q: query(),
      regex: useRegex(),
      cs: caseSensitive(),
      gitignore: respectGitignore(),
    });
  }

  /** True when the shown result was found with the current query and options. */
  const resultIsCurrent = () => {
    const o = resultOpts();
    return !!o && !!result() && o.path === props.rootPath && o.q === query()
      && o.regex === useRegex() && o.cs === caseSensitive() && o.gitignore === respectGitignore();
  };

  /** Replaces within the shown search hits only (all of them, or `targetFile`). */
  async function runReplace(targetFile?: string) {
    const shown = result(), found = resultOpts();
    if (!shown || !found || !resultIsCurrent() || replacing() || busy()) return;
    const files = targetFile
      ? [targetFile]
      : shown.files.filter(f => f.matches.length > 0).map(f => f.path);
    if (files.length === 0) return;
    const partial = !targetFile && (shown.truncated || !!shown.cancelled);
    setReplacing(() => true);
    setError(() => "");
    setNotice(() => "");
    try {
      const res = await replaceFiles({
        path: found.path,
        files,
        query: found.q,
        replacement: replacement(),
        regex: found.regex,
        caseSensitive: found.cs,
      });
      setNotice(() =>
        res.replacements === 0 ? "변경된 항목이 없습니다."
          : partial ? `결과가 많아 ${res.files_changed}개 파일만 변경되었습니다.`
          : `${res.files_changed}개 파일에서 ${res.replacements}건 바꿈`,
      );
      if (res.files_changed > 0) {
        props.onReplaced(files);
      }
      void executeSearch(found);
    } catch (e) {
      setError(() => errorLabel(e));
    } finally {
      setReplacing(() => false);
    }
  }

  function toggleGroup(path: string) {
    setCollapsed(prev => {
      const next = new Set(prev);
      if (next.has(path)) next.delete(path);
      else next.add(path);
      return next;
    });
  }

  const files = createMemo<SearchFileMatch[]>(() => result()?.files ?? [], { name: "FolderSearch.files" });
  const visibleFiles = createMemo<SearchFileMatch[]>(() => {
    const list = files();
    const maxFiles = fileLimit();
    const maxRows = rowBudget();
    const collapsedSet = collapsed();
    const out: SearchFileMatch[] = [];
    let rows = 0;
    for (let i = 0; i < list.length && out.length < maxFiles; i++) {
      const f = list[i]!;
      const fRows = 1 + (collapsedSet.has(f.path) ? 0 : f.matches.length);
      if (out.length > 0 && rows + fRows > maxRows) break;
      out.push(f);
      rows += fRows;
    }
    return out;
  }, { name: "FolderSearch.visibleFiles" });
  const remainingFiles = () => files().length - visibleFiles().length;

  function ensureObserver(): IntersectionObserver | undefined {
    if (observer || !resultsEl || typeof IntersectionObserver === "undefined") return observer;
    observer = new IntersectionObserver(
      entries => {
        if (entries.some(e => e.isIntersecting) && remainingFiles() > 0) {
          loadMore();
        }
      },
      { root: resultsEl, rootMargin: `0px 0px ${LOAD_AHEAD_PX}px 0px` },
    );
    return observer;
  }

  // If the current batch still leaves the sentinel inside the viewport + lookahead,
  // step one batch per animation frame until the viewport is filled.
  createEffect(() => ({ res: result(), len: visibleFiles().length }), () => {
    if (fillRaf !== undefined) {
      cancelAnimationFrame(fillRaf);
      fillRaf = undefined;
    }
    if (remainingFiles() <= 0 || !resultsEl || !sentinelEl) return;
    fillRaf = requestAnimationFrame(() => {
      fillRaf = undefined;
      if (remainingFiles() <= 0 || !resultsEl || !sentinelEl) return;
      const rootRect = resultsEl.getBoundingClientRect();
      const sentinelRect = sentinelEl.getBoundingClientRect();
      if (sentinelRect.top <= rootRect.bottom + LOAD_AHEAD_PX) {
        loadMore();
      }
    });
  });

  const canReplaceAll = () => resultIsCurrent() && !busy() && !replacing() && (result()?.total_matches ?? 0) > 0;
  const summaryText = createMemo(() => {
    if (error()) return error();
    if (replacing()) return "바꾸는 중…";
    const res = result();
    if (!res) return busy() ? "검색 중…" : notice();
    const suffix = res.cancelled ? " (중지됨)" : res.truncated ? " (일부 생략)" : "";
    const base = res.files.length > 0 && res.total_matches === 0
      ? `${res.files.length}개 파일${suffix}`
      : `${res.files.length}개 파일 · ${res.total_matches}개 결과${suffix}`;
    const tail = busy() ? "검색 중…" : notice();
    return tail ? `${base} · ${tail}` : base;
  }, { name: "FolderSearch.summaryText" });

  return <div class={css.panel}>
    <div class={css.controls}>
      <div class={css.row}>
        <button type="button" class={css.toggleChevronBtn}
          data-open={showReplace() ? "yes" : undefined}
          aria-label="바꾸기 토글" data-tip="바꾸기"
          aria-expanded={showReplace() ? "true" : "false"}
          onClick={() => setShowReplace(v => !v)}>
          <ChevronRight aria-hidden="true" />
        </button>
        <div class={css.inputBox}>
          <input ref={el => {
            queueMicrotask(() => {
              if (el.isConnected) {
                el.focus({ preventScroll: true });
                return;
              }
              focusRaf = requestAnimationFrame(() => {
                focusRaf = undefined;
                if (el.isConnected) el.focus({ preventScroll: true });
              });
            });
          }}
            type="text" class={css.input}
            placeholder="검색…"
            value={query()}
            onCompositionStart={() => { composing = true; }}
            onCompositionEnd={e => {
              composing = false;
              const next = e.currentTarget.value;
              setNotice(() => "");
              setQuery(() => next);
              if (next) triggerImmediateSearch();
            }}
            onInput={e => { setNotice(() => ""); setQuery(() => e.currentTarget.value); }}
            onKeyDown={e => {
              if (e.key === "Enter") { e.preventDefault(); triggerImmediateSearch(); }
              else if (e.key === "Escape") { e.preventDefault(); props.onClose(); }
            }} />
          <button type="button" class={css.optBtn}
            data-active={caseSensitive() ? "yes" : undefined}
            aria-pressed={caseSensitive() ? "true" : "false"}
            aria-label="대소문자 구분" data-tip="대소문자 구분"
            onClick={() => setCaseSensitive(v => !v)}>
            <CaseSensitive aria-hidden="true" />
          </button>
          <button type="button" class={css.optBtn}
            data-active={useRegex() ? "yes" : undefined}
            aria-pressed={useRegex() ? "true" : "false"}
            aria-label="정규식 사용" data-tip="정규식 사용"
            onClick={() => setUseRegex(v => !v)}>
            <RegexIcon aria-hidden="true" />
          </button>
          <button type="button" class={css.optBtn}
            data-active={respectGitignore() ? "yes" : undefined}
            aria-pressed={respectGitignore() ? "true" : "false"}
            aria-label=".gitignore 제외" data-tip=".gitignore 제외"
            onClick={() => setRespectGitignore(v => !v)}>
            <EyeOff aria-hidden="true" />
          </button>
        </div>
      </div>

      <Show when={showReplace()}>
        <div class={css.row}>
          <span class={css.chevronSpacer} aria-hidden="true" />
          <div class={css.inputBox}>
            <input type="text" class={css.input}
              placeholder="바꾸기…"
              value={replacement()}
              onInput={e => setReplacement(() => e.currentTarget.value)}
              onKeyDown={e => {
                if (e.key === "Escape") { e.preventDefault(); props.onClose(); }
              }} />
          </div>
          <button type="button" class={css.actionBtn}
            disabled={!canReplaceAll()}
            aria-label="모두 바꾸기" data-tip="모두 바꾸기"
            onClick={() => void runReplace()}>
            <ReplaceAll aria-hidden="true" />
          </button>
        </div>
      </Show>
    </div>

    <div ref={el => { resultsEl = el; }} class={css.results} aria-busy={busy() || replacing() ? "true" : "false"}>
      <Show when={summaryText()}>
        <div class={css.summary} data-error={error() ? "yes" : undefined} role="status">
          <Show when={busy()} fallback={
            <Show when={!error() && !replacing() && result()}>
              <span class={css.doneIcon} data-stopped={result()?.cancelled ? "yes" : undefined} aria-hidden="true">
                <Check />
              </span>
            </Show>
          }>
            <button type="button" class={css.stopBtn}
              aria-label="검색 중지" data-tip="검색 중지"
              onClick={stopSearch}>
              <Pause aria-hidden="true" />
            </button>
          </Show>
          <span>{summaryText()}</span>
        </div>
      </Show>
      <Show when={!query()}>
        <p class={css.empty}>현재 폴더 내에서 파일명과 텍스트/정규식을 검색합니다.</p>
      </Show>
      <Show when={query() && !busy() && !error() && files().length === 0}>
        <p class={css.empty}>일치하는 결과가 없습니다.</p>
      </Show>
      <For each={visibleFiles()} keyed={f => f.path}>{file => {
        const filePath = () => file().path;
        const fileName = () => file().name;
        const fileDir = () => dirOf(file().rel);
        const hasLineMatches = () => file().matches.length > 0;
        const isOpen = () => !collapsed().has(filePath());
        const stats = () => props.statsOf(filePath());
        return <div class={css.fileGroup}>
          <div class={css.fileHeader}>
            <Show when={hasLineMatches()} fallback={<span class={css.groupChevronSpacer} aria-hidden="true" />}>
              <button type="button" class={css.groupChevronBtn}
                data-open={isOpen() ? "yes" : undefined}
                aria-label={isOpen() ? "접기" : "펼치기"}
                onClick={() => toggleGroup(filePath())}>
                <ChevronRight aria-hidden="true" />
              </button>
            </Show>
            <div role="button" tabindex={0} class={css.fileMain}
              onKeyDown={e => { if (e.key === "Enter" || e.key === " ") { e.preventDefault(); props.onOpenFile(filePath()); } }}
              onClick={() => props.onOpenFile(filePath())}
              onPointerDown={e => {
                if (!e.isPrimary) return;
                const el = e.currentTarget as HTMLElement;
                dragSource(e, { kind: "filePath", id: filePath() }, {
                  copy: () => el,
                  hold: (x, y) => props.onFileContextMenu(x, y, filePath(), fileName()),
                });
              }}
              onContextMenu={e => {
                e.preventDefault();
                e.stopPropagation();
                props.onFileContextMenu(e.clientX, e.clientY, filePath(), fileName());
              }}>
              <FileIcon path={filePath()} class={css.fileIcon} />
              <span class={css.fileName}>
                {splitNameSegments(fileName(), file().name_spans).map(seg =>
                  seg.hit ? <mark class={css.matchMark}>{seg.text}</mark> : seg.text,
                )}
              </span>
              <Show when={fileDir()}><span class={css.fileDir}>{fileDir()}</span></Show>
              <Show when={stats()}>{s =>
                <span class={css.diffMeta}>
                  <span class={css.diffPlus}>+{s().added}</span> <span class={css.diffMinus}>−{s().removed}</span>
                </span>}
              </Show>
            </div>
            <Show when={hasLineMatches()}>
              <span class={css.countBadge}>{file().matches.length}{file().more ? "+" : ""}</span>
            </Show>
            <Show when={showReplace() && hasLineMatches()}>
              <button type="button" class={css.fileReplaceBtn}
                disabled={replacing() || busy() || !resultIsCurrent()}
                aria-label="이 파일에서 모두 바꾸기" data-tip="이 파일에서 모두 바꾸기"
                onClick={e => { e.stopPropagation(); void runReplace(filePath()); }}>
                <Replace aria-hidden="true" />
              </button>
            </Show>
          </div>
          <Show when={hasLineMatches() && isOpen()}>
            <div class={css.matchList}>
              <For each={file().matches} keyed={m => `${m.line}:${m.col}`}>{m =>
                <button type="button" class={css.matchRow}
                  onClick={() => props.onOpenFile(filePath(), m().line)}>
                  <span class={css.lineNo}>{m().line}</span>
                  <span class={css.snippet}>
                    {m().prefix}
                    <mark class={css.matchMark} data-replacing={showReplace() ? "yes" : undefined}>{m().matched}</mark>
                    <Show when={showReplace() && replacement().length > 0}>
                      <span class={css.replacePreview}>{replacement()}</span>
                    </Show>
                    {m().suffix}
                  </span>
                </button>}
              </For>
              <Show when={file().more}>
                <p class={css.moreNote}>이 파일에 추가 결과가 더 있습니다.</p>
              </Show>
            </div>
          </Show>
        </div>;
      }}</For>
      <Show when={remainingFiles() > 0}>
        <div
          ref={el => {
            const obs = ensureObserver();
            if (sentinelEl && sentinelEl !== el) obs?.unobserve(sentinelEl);
            sentinelEl = el;
            obs?.observe(el);
          }}
          class={css.loadMoreSentinel}>
          <button type="button" class={css.loadMoreBtn} onClick={loadMore}>
            더 보기 ({remainingFiles()}개 파일 남음)
          </button>
        </div>
      </Show>
    </div>
  </div>;
}
