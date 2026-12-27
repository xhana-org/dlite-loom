import Check from "@lucide/solid/icons/check";
import FileCode from "@lucide/solid/icons/file-code";
import FileDiff from "@lucide/solid/icons/file-diff";
import FolderIcon from "@lucide/solid/icons/folder";
import Globe from "@lucide/solid/icons/globe";
import ImageIcon from "@lucide/solid/icons/image";
import Pin from "@lucide/solid/icons/pin";
import Plus from "@lucide/solid/icons/plus";
import Puzzle from "@lucide/solid/icons/puzzle";
import Search from "@lucide/solid/icons/search";
import X from "@lucide/solid/icons/x";
import { createEffect, createMemo, createSignal, For, Match, onSettled, Show, Switch } from "solid-js";
import type { Bookmark } from "../../../services/bookmarks";
import { previewPath } from "../../../services/files";
import { listPlugins } from "../../../services/plugins";
import { openMenu as openContextMenu } from "../../../shared/interactions/contextMenu";
import { buildLauncherEmptyMenu, buildLauncherItemMenu } from "../../../shared/interactions/menus";
import { press } from "../../../shared/interactions/press";
import {
  addBookmark,
  bookmarks,
  DEFAULT_FILES_ADDRESS,
  displayTitle,
  isBookmarked,
  launcherCategory,
  moveBookmark,
  removeBookmark,
  renameBookmark,
  setBackground,
  setGridCols,
  type LauncherCategory,
} from "../state/bookmarks";
import { pluginStateOf } from "../state/pluginScripts";
import { webGuess } from "../state/previewView";
import * as css from "./LauncherView.css";

const LABEL_BUDGET = 52;
const bgCache = new Map<string, string>();

interface CatalogEntry {
  title: string;
  address: string;
  category: LauncherCategory;
}

const BUILTIN_ENTRIES: readonly CatalogEntry[] = [
  { title: "파일", address: DEFAULT_FILES_ADDRESS, category: "files" },
  { title: "변경 내역", address: "diff", category: "diff" },
  { title: "플러그인 목록", address: "plugin/", category: "plugin" },
];

function CategoryGlyph(props: { kind: LauncherCategory }) {
  return (
    <Switch fallback={<FileCode aria-hidden="true" />}>
      <Match when={props.kind === "files"}><FolderIcon aria-hidden="true" /></Match>
      <Match when={props.kind === "diff"}><FileDiff aria-hidden="true" /></Match>
      <Match when={props.kind === "plugin"}><Puzzle aria-hidden="true" /></Match>
      <Match when={props.kind === "web"}><Globe aria-hidden="true" /></Match>
      <Match when={props.kind === "image"}><ImageIcon aria-hidden="true" /></Match>
    </Switch>
  );
}

function pluginNameOf(address: string): string | null {
  const match = /^plugin\/(.+)$/i.exec(address.trim());
  return match ? match[1]!.trim() : null;
}

function defaultTitleFor(address: string): string {
  const trimmed = address.trim();
  if (/^https?:\/\//i.test(trimmed)) {
    try { return new URL(trimmed).host || trimmed; } catch { return trimmed; }
  }
  const plugin = pluginNameOf(trimmed);
  if (plugin) return plugin;
  return trimmed.replace(/[\\/]+$/, "").split(/[\\/]/).pop() || trimmed;
}

type PromptState =
  | { kind: "rename"; address: string; value: string }
  | { kind: "background"; value: string };

/** Mobile-app style preview home screen: free-cell icon grid, custom background, and quick-add dock. */
export function LauncherView(props: { onOpen: (address: string) => void }) {
  let gridEl: HTMLDivElement | undefined;
  let canvasEl: HTMLDivElement | undefined;
  let dockEl: HTMLDivElement | undefined;
  let dropCellEl: HTMLDivElement | undefined;

  const state = createMemo(() => bookmarks(), { name: "LauncherView.state" });
  const cols = createMemo(() => state().gridCols || 4, { name: "LauncherView.cols" });
  const items = createMemo(() => state().items, { name: "LauncherView.items" });

  // Measured grid box dimensions for responsive tile sizing and free-cell hit testing.
  const [gridW, setGridW] = createSignal(320);
  const [gridH, setGridH] = createSignal(420);
  const cellW = createMemo(() => Math.max(64, gridW() / cols()), { name: "LauncherView.cellW" });
  const iconSize = createMemo(() => Math.round(Math.min(Math.max(cellW() * 0.56, 44), 76)), { name: "LauncherView.iconSize" });
  const rowH = createMemo(() => iconSize() + LABEL_BUDGET, { name: "LauncherView.rowH" });
  const maxRow = createMemo(() => items().reduce((acc, item) => Math.max(acc, item.row), 0), { name: "LauncherView.maxRow" });
  const canvasH = createMemo(() => Math.max(gridH(), (maxRow() + 2) * rowH()), { name: "LauncherView.canvasH" });

  // Background image loading via host file_preview (works on both desktop and remote mobile).
  const [bgSrc, setBgSrc] = createSignal<string | null>(null);
  createEffect(() => state().background, (path) => {
    if (!path) {
      setBgSrc(() => null);
      return;
    }
    const cached = bgCache.get(path);
    if (cached) {
      setBgSrc(() => cached);
      return;
    }
    let cancelled = false;
    void previewPath(path, null).then((res) => {
      if (cancelled) return;
      if (res && res.kind === "image") {
        const url = `data:${res.mime ?? "image/png"};base64,${res.text}`;
        bgCache.set(path, url);
        setBgSrc(() => url);
      } else {
        setBgSrc(() => null);
      }
    }).catch(() => {
      if (!cancelled) setBgSrc(() => null);
    });
    return () => { cancelled = true; };
  });

  // Sync grid metrics to CSS custom properties (no inline style props in JSX).
  createEffect(
    () => ({ cols: cols(), rowH: rowH(), iconSize: iconSize(), canvasH: canvasH() }),
    (m) => {
      if (!canvasEl) return;
      canvasEl.style.setProperty("--cols", String(m.cols));
      canvasEl.style.setProperty("--row-h", `${m.rowH}px`);
      canvasEl.style.setProperty("--icon-size", `${m.iconSize}px`);
      canvasEl.style.setProperty("--canvas-h", `${m.canvasH}px`);
    },
  );

  // Dragging state for free-cell placement.
  const [draggingAddress, setDraggingAddress] = createSignal<string | null>(null);
  const [dropTarget, setDropTarget] = createSignal<{ col: number; row: number } | null>(null);
  createEffect(() => dropTarget(), (cell) => {
    if (!dropCellEl || !cell) return;
    dropCellEl.style.setProperty("--col", String(cell.col));
    dropCellEl.style.setProperty("--row", String(cell.row));
  });

  // Bottom quick-add / plugin search dock.
  const [query, setQuery] = createSignal("");
  const [listOpen, setListOpen] = createSignal(false);
  const [plugins, setPlugins] = createSignal<string[]>([]);
  const [pluginsLoaded, setPluginsLoaded] = createSignal(false);
  const panelOpen = createMemo(() => query().trim() !== "" || listOpen(), { name: "LauncherView.panelOpen" });

  createEffect(() => panelOpen(), (open) => {
    if (!open || pluginsLoaded()) return;
    let cancelled = false;
    void listPlugins().then((catalog) => {
      if (cancelled) return;
      setPlugins(() => catalog.names);
      setPluginsLoaded(() => true);
    }).catch(() => {
      if (!cancelled) setPluginsLoaded(() => true);
    });
    return () => { cancelled = true; };
  });

  const filteredCatalog = createMemo((): CatalogEntry[] => {
    const q = query().trim().toLowerCase();
    const all: CatalogEntry[] = [
      ...BUILTIN_ENTRIES,
      ...plugins().map((name): CatalogEntry => ({
        title: name,
        address: `plugin/${name}`,
        category: "plugin",
      })),
    ];
    if (!q) return all;
    return all.filter(entry =>
      entry.title.toLowerCase().includes(q) || entry.address.toLowerCase().includes(q),
    );
  }, { name: "LauncherView.filteredCatalog" });

  /** When the user types a URL or path not in the catalog, offer direct pinning/opening. */
  const customCandidate = createMemo((): CatalogEntry | null => {
    const raw = query().trim();
    if (!raw) return null;
    const guessed = /^https?:\/\//i.test(raw) ? raw : webGuess(raw);
    const address = guessed ?? raw;
    if (filteredCatalog().some(e => e.address.toLowerCase() === address.toLowerCase())) return null;
    return {
      title: defaultTitleFor(address),
      address,
      category: launcherCategory(address),
    };
  }, { name: "LauncherView.customCandidate" });

  // Rename / Background path inline prompt.
  const [prompt, setPrompt] = createSignal<PromptState | null>(null);
  let promptInputEl: HTMLInputElement | undefined;
  createEffect(() => prompt()?.kind ?? null, (kind) => {
    if (kind) requestAnimationFrame(() => { promptInputEl?.focus(); promptInputEl?.select(); });
  });

  function closePanel() {
    setQuery(() => "");
    setListOpen(() => false);
  }

  function togglePanel() {
    if (panelOpen()) closePanel();
    else setListOpen(() => true);
  }

  onSettled(() => {
    const measure = () => {
      if (!gridEl) return;
      const cs = getComputedStyle(gridEl);
      const padX = parseFloat(cs.paddingLeft) + parseFloat(cs.paddingRight);
      const padY = parseFloat(cs.paddingTop) + parseFloat(cs.paddingBottom);
      setGridW(() => Math.max(160, gridEl!.clientWidth - padX));
      setGridH(() => Math.max(200, gridEl!.clientHeight - padY));
    };
    measure();
    const observer = gridEl ? new ResizeObserver(measure) : null;
    if (observer && gridEl) observer.observe(gridEl);

    const onOutside = (e: PointerEvent) => {
      if (panelOpen() && e.target instanceof Node && !dockEl?.contains(e.target)) {
        closePanel();
      }
    };
    window.addEventListener("pointerdown", onOutside, true);
    return () => {
      observer?.disconnect();
      window.removeEventListener("pointerdown", onOutside, true);
    };
  });

  function cellAtPoint(clientX: number, clientY: number): { col: number; row: number } | null {
    if (!canvasEl) return null;
    const rect = canvasEl.getBoundingClientRect();
    const c = cols();
    const rh = rowH();
    if (rect.width <= 0 || rh <= 0) return null;
    const col = Math.max(0, Math.min(c - 1, Math.floor(((clientX - rect.left) / rect.width) * c)));
    const row = Math.max(0, Math.floor((clientY - rect.top) / rh));
    return { col, row };
  }

  function openItemMenu(item: Bookmark, x: number, y: number) {
    openContextMenu(x, y, buildLauncherItemMenu({
      address: item.address,
      handlers: {
        open: (addr) => props.onOpen(addr),
        rename: (addr) => {
          const found = items().find(i => i.address === addr);
          if (found) setPrompt(() => ({ kind: "rename", address: addr, value: displayTitle(found) }));
        },
        remove: (addr) => { void removeBookmark(addr); },
      },
    }));
  }

  function openEmptyMenu(x: number, y: number) {
    openContextMenu(x, y, buildLauncherEmptyMenu({
      gridCols: cols(),
      hasBackground: state().background !== null,
      handlers: {
        setGridCols: (n) => { void setGridCols(n); },
        setBackground: () => setPrompt(() => ({ kind: "background", value: state().background ?? "" })),
        clearBackground: () => { void setBackground(null); },
      },
    }));
  }

  function onIconPointerDown(item: Bookmark, e: PointerEvent) {
    const el = e.currentTarget as HTMLElement;
    let ghost: HTMLElement | null = null;
    let lastTarget: { col: number; row: number } | null = null;

    press(e, {
      start: () => {
        const rect = el.getBoundingClientRect();
        ghost = el.cloneNode(true) as HTMLElement;
        ghost.removeAttribute("data-dragging");
        ghost.classList.add(css.appGhost);
        ghost.style.left = `${rect.left}px`;
        ghost.style.top = `${rect.top}px`;
        ghost.style.width = `${rect.width}px`;
        ghost.style.height = `${rect.height}px`;
        document.body.appendChild(ghost);
        setDraggingAddress(() => item.address);
        lastTarget = { col: item.col, row: item.row };
        setDropTarget(() => lastTarget);
        return true;
      },
      move: (ev, dx, dy) => {
        if (ghost) ghost.style.transform = `translate(${dx}px, ${dy}px)`;
        const next = cellAtPoint(ev.clientX, ev.clientY);
        if (next && (!lastTarget || next.col !== lastTarget.col || next.row !== lastTarget.row)) {
          lastTarget = next;
          setDropTarget(() => next);
        }
      },
      end: (commit) => {
        ghost?.remove();
        ghost = null;
        setDraggingAddress(() => null);
        setDropTarget(() => null);
        if (commit && lastTarget && (lastTarget.col !== item.col || lastTarget.row !== item.row)) {
          void moveBookmark(item.address, lastTarget.col, lastTarget.row);
        }
      },
      hold: (x, y) => openItemMenu(item, x, y),
    });
  }

  function onGridPointerDown(e: PointerEvent) {
    if (e.target instanceof Element && e.target.closest("[data-launcher-icon]")) return;
    press(e, { hold: (x, y) => openEmptyMenu(x, y) });
  }

  function submitPrompt(e: SubmitEvent) {
    e.preventDefault();
    const current = prompt();
    if (!current) return;
    if (current.kind === "rename") {
      void renameBookmark(current.address, current.value);
    } else {
      void setBackground(current.value.trim() || null);
    }
    setPrompt(() => null);
  }

  function submitSearch(e: SubmitEvent) {
    e.preventDefault();
    const custom = customCandidate();
    const first = custom ?? filteredCatalog()[0];
    if (!first) return;
    props.onOpen(first.address);
    closePanel();
  }

  return (
    <div
      class={css.container}
      data-has-bg={bgSrc() ? "yes" : undefined}
      onContextMenu={(e) => {
        if (e.target instanceof Element && e.target.closest("[data-launcher-icon], [data-launcher-dock]")) return;
        e.preventDefault();
        openEmptyMenu(e.clientX, e.clientY);
      }}
    >
      <Show when={bgSrc()}>{url => (
        <>
          <img class={css.bgImg} src={url()} alt="" />
          <div class={css.bgScrim} aria-hidden="true" />
        </>
      )}</Show>

      <div ref={gridEl} class={css.grid} onPointerDown={onGridPointerDown}>
        <div ref={canvasEl} class={css.canvas}>
          <Show when={dropTarget()}>
            <div ref={dropCellEl} class={css.dropCell} aria-hidden="true">
              <div class={css.dropCellInner} />
            </div>
          </Show>

          <For each={items()}>{(item) => {
            const kind = createMemo(() => launcherCategory(item.address), { name: "LauncherView.itemKind" });
            const pluginName = createMemo(() => pluginNameOf(item.address), { name: "LauncherView.pluginName" });
            const running = createMemo(() => {
              const name = pluginName();
              return !!name && (pluginStateOf(name)?.scripts.some(s => s.running) ?? false);
            }, { name: "LauncherView.pluginRunning" });
            let cellEl: HTMLDivElement | undefined;
            createEffect(() => [item.col, item.row] as const, ([col, row]) => {
              if (!cellEl) return;
              cellEl.style.setProperty("--col", String(col));
              cellEl.style.setProperty("--row", String(row));
            });

            return (
              <div
                ref={(el) => {
                  cellEl = el;
                  el.style.setProperty("--col", String(item.col));
                  el.style.setProperty("--row", String(item.row));
                }}
                class={css.appCell}
                data-launcher-icon=""
                data-dragging={draggingAddress() === item.address ? "yes" : undefined}
                role="button"
                tabindex={0}
                title={item.address}
                onClick={() => props.onOpen(item.address)}
                onKeyDown={(e) => {
                  if (e.key === "Enter" || e.key === " ") {
                    e.preventDefault();
                    props.onOpen(item.address);
                  }
                }}
                onPointerDown={(e) => onIconPointerDown(item, e)}
                onContextMenu={(e) => {
                  e.preventDefault();
                  e.stopPropagation();
                  openItemMenu(item, e.clientX, e.clientY);
                }}
              >
                <div class={css.tile} data-kind={kind()}>
                  <CategoryGlyph kind={kind()} />
                  <Show when={running()}><span class={css.liveDot} aria-hidden="true" /></Show>
                </div>
                <span class={css.label}>{displayTitle(item)}</span>
              </div>
            );
          }}</For>

          <Show when={items().length === 0}>
            <p class={css.emptyHint}>
              아래 + 버튼이나 주소창의 ★ 버튼으로 앱, 플러그인, 웹사이트, 폴더를 추가하세요.
            </p>
          </Show>
        </div>
      </div>

      <div ref={dockEl} class={css.dockWrap} data-launcher-dock="">
        <Show when={panelOpen()}>
          <ul class={css.results} role="listbox" aria-label="앱 및 플러그인 추가">
            <Show when={customCandidate()}>{entry => {
              const pinned = () => { const e = customCandidate(); return !!e && isBookmarked(e.address); };
              return (
                <li class={css.resultRow}>
                  <button type="button" class={css.resultOpen} onClick={() => {
                    const e = customCandidate();
                    if (!e) return;
                    props.onOpen(e.address);
                    closePanel();
                  }}>
                    <CategoryGlyph kind={entry().category} />
                    <span class={css.resultText}>
                      <strong>{entry().title}</strong>
                      <small>{entry().address}</small>
                    </span>
                  </button>
                  <button
                    type="button"
                    class={css.resultPin}
                    data-pinned={pinned() ? "yes" : undefined}
                    aria-label={pinned() ? "홈에서 제거" : "홈에 고정"}
                    data-tip={pinned() ? "홈에서 제거" : "홈에 고정"}
                    onClick={() => {
                      const e = customCandidate();
                      if (!e) return;
                      if (isBookmarked(e.address)) void removeBookmark(e.address);
                      else void addBookmark({ title: e.title, address: e.address });
                    }}
                  >
                    <Show when={pinned()} fallback={<Pin aria-hidden="true" />}><Check aria-hidden="true" /></Show>
                  </button>
                </li>
              );
            }}</Show>

            <For each={filteredCatalog()} fallback={
              <Show when={!customCandidate()}>
                <li class={css.resultStatus}>일치하는 항목이 없습니다.</li>
              </Show>
            }>{entry => {
              const pinned = () => isBookmarked(entry.address);
              return (
                <li class={css.resultRow}>
                  <button type="button" class={css.resultOpen} onClick={() => { props.onOpen(entry.address); closePanel(); }}>
                    <CategoryGlyph kind={entry.category} />
                    <span class={css.resultText}>
                      <strong>{entry.title}</strong>
                      <small>{entry.address}</small>
                    </span>
                  </button>
                  <button
                    type="button"
                    class={css.resultPin}
                    data-pinned={pinned() ? "yes" : undefined}
                    aria-label={pinned() ? "홈에서 제거" : "홈에 고정"}
                    data-tip={pinned() ? "홈에서 제거" : "홈에 고정"}
                    onClick={() => {
                      if (pinned()) void removeBookmark(entry.address);
                      else void addBookmark({ title: entry.title, address: entry.address });
                    }}
                  >
                    <Show when={pinned()} fallback={<Pin aria-hidden="true" />}><Check aria-hidden="true" /></Show>
                  </button>
                </li>
              );
            }}</For>
          </ul>
        </Show>

        <form class={css.searchBox} onSubmit={submitSearch}>
          <Search class={css.searchIcon} aria-hidden="true" />
          <input
            class={css.searchInput}
            type="text"
            spellcheck={false}
            autocomplete="off"
            aria-label="앱 및 플러그인 검색"
            placeholder="플러그인 검색 또는 웹·경로 추가…"
            value={query()}
            onInput={(e) => setQuery(() => e.currentTarget.value)}
            onKeyDown={(e) => { if (e.key === "Escape") { closePanel(); e.currentTarget.blur(); } }}
          />
        </form>
        <button
          type="button"
          class={css.listBtn}
          data-open={panelOpen() ? "yes" : undefined}
          aria-label={panelOpen() ? "목록 닫기" : "앱 및 플러그인 추가"}
          data-tip={panelOpen() ? "목록 닫기" : "앱 및 플러그인 추가"}
          onClick={togglePanel}
        >
          <Show when={panelOpen()} fallback={<Plus aria-hidden="true" />}><X aria-hidden="true" /></Show>
        </button>
      </div>

      <Show when={prompt()}>{current => (
        <div
          class={css.promptBackdrop}
          onPointerDown={(e) => { if (e.target === e.currentTarget) setPrompt(() => null); }}
        >
          <form class={css.promptCard} onSubmit={submitPrompt}>
            <strong>{current().kind === "rename" ? "아이콘 이름 변경" : "배경 이미지 설정"}</strong>
            <Show when={current().kind === "background"}>
              <p>이미지 파일 경로를 입력하거나, 파일 브라우저에서 이미지를 열어 "홈 배경으로 설정"을 누르세요.</p>
            </Show>
            <input
              ref={(el) => { promptInputEl = el; }}
              class={css.promptInput}
              type="text"
              spellcheck={false}
              placeholder={current().kind === "rename" ? "표시할 이름" : "예: E:\\Pictures\\wallpaper.jpg"}
              value={current().value}
              onInput={(e) => {
                const value = e.currentTarget.value;
                setPrompt((prev) => (prev ? { ...prev, value } : null));
              }}
              onKeyDown={(e) => { if (e.key === "Escape") setPrompt(() => null); }}
            />
            <div class={css.promptActions}>
              <Show when={current().kind === "background"}>
                <button
                  type="button"
                  class={css.promptBtn}
                  data-leading="yes"
                  onClick={() => {
                    setPrompt(() => null);
                    props.onOpen(DEFAULT_FILES_ADDRESS);
                  }}
                >
                  파일에서 찾기
                </button>
              </Show>
              <button type="button" class={css.promptBtn} onClick={() => setPrompt(() => null)}>취소</button>
              <button type="submit" class={css.promptBtn} data-primary="yes">저장</button>
            </div>
          </form>
        </div>
      )}</Show>
    </div>
  );
}
