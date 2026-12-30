import FileCode from "@lucide/solid/icons/file-code";
import FileDiff from "@lucide/solid/icons/file-diff";
import FolderIcon from "@lucide/solid/icons/folder";
import Globe from "@lucide/solid/icons/globe";
import ImageIcon from "@lucide/solid/icons/image";
import Puzzle from "@lucide/solid/icons/puzzle";
import { createEffect, createMemo, createSignal, For, Match, onSettled, Show, Switch } from "solid-js";
import type { Bookmark } from "../../../services/bookmarks";
import { desktopDirectory, previewPath } from "../../../services/files";
import { resolveLauncherIcon } from "../../../shared/icons/launcherIcons";
import { openMenu as openContextMenu } from "../../../shared/interactions/contextMenu";
import { closeDialog, openDialog } from "../../../shared/interactions/dialog";
import {
  buildLauncherBackgroundDialog,
  buildLauncherRenameDialog,
} from "../../../shared/interactions/dialogs";
import { dragSource, dropArea } from "../../../shared/interactions/drag";
import { buildLauncherEmptyMenu, buildLauncherItemMenu } from "../../../shared/interactions/menus";
import { press } from "../../../shared/interactions/press";
import {
  homeItemKind,
  homeItemTitle,
  homeState,
  isBuiltinHomeAddress,
  moveHomeItem,
  removeHomeItem,
  renameHomeItem,
  setHomeBackground,
  setHomeGridCols,
  type HomeItemKind,
} from "../state/bookmarks";
import { ensurePluginIcons, pluginIconOf } from "../state/pluginIcons";
import { pluginStateOf } from "../state/pluginScripts";
import { DEFAULT_FILES_ADDRESS, previewAddress } from "../state/previewAddress";
import * as css from "./LauncherView.css";

const LABEL_BUDGET = 52;

let cachedBg: { path: string; url: string } | null = null;

function CategoryGlyph(props: { kind: HomeItemKind }) {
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

/** Mobile-app style preview home screen: free-cell icon grid, custom background, and plugin catalog modal. */
export function LauncherView(props: { onOpen: (address: string) => void }) {
  let gridEl: HTMLDivElement | undefined;
  let canvasEl: HTMLDivElement | undefined;

  const state = createMemo(() => homeState(), { name: "LauncherView.state" });
  const cols = createMemo(() => state().gridCols || 4, { name: "LauncherView.cols" });
  const items = createMemo(() => state().items, { name: "LauncherView.items" });

  const [gridW, setGridW] = createSignal(320);
  const [gridH, setGridH] = createSignal(420);
  const cellW = createMemo(() => Math.max(64, gridW() / cols()), { name: "LauncherView.cellW" });
  const iconSize = createMemo(() => Math.round(Math.min(Math.max(cellW() * 0.56, 44), 76)), { name: "LauncherView.iconSize" });
  const rowH = createMemo(() => iconSize() + LABEL_BUDGET, { name: "LauncherView.rowH" });
  const maxRow = createMemo(() => items().reduce((acc, item) => Math.max(acc, item.row), 0), { name: "LauncherView.maxRow" });
  const canvasH = createMemo(() => Math.max(gridH(), (maxRow() + 2) * rowH()), { name: "LauncherView.canvasH" });

  const [bgSrc, setBgSrc] = createSignal<string | null>(null);
  createEffect(() => state().background, (path) => {
    if (!path) {
      setBgSrc(() => null);
      return;
    }
    if (cachedBg?.path === path) {
      setBgSrc(() => cachedBg!.url);
      return;
    }
    let cancelled = false;
    void previewPath(path, null).then((res) => {
      if (cancelled) return;
      if (res && res.kind === "image") {
        const url = `data:${res.mime ?? "image/png"};base64,${res.text}`;
        cachedBg = { path, url };
        setBgSrc(() => url);
      } else {
        setBgSrc(() => null);
      }
    }).catch(() => {
      if (!cancelled) setBgSrc(() => null);
    });
    return () => { cancelled = true; };
  });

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

  function cellAt(clientX: number, clientY: number) {
    if (!canvasEl) return null;
    const rect = canvasEl.getBoundingClientRect();
    const c = cols();
    const rh = rowH();
    if (rect.width <= 0 || rh <= 0) return null;
    const col = Math.max(0, Math.min(c - 1, Math.floor(((clientX - rect.left) / rect.width) * c)));
    const row = Math.max(0, Math.floor((clientY - rect.top) / rh));
    const w = rect.width / c;
    return { col, row, box: new DOMRect(rect.left + col * w, rect.top + row * rh, w, rh) };
  }

  onSettled(() => {
    ensurePluginIcons();
    if (canvasEl) {
      dropArea(canvasEl, "launcherGrid", {
        over: (_item, pt) => cellAt(pt.x, pt.y)?.box ?? null,
        drop: (item, pt) => {
          const hit = cellAt(pt.x, pt.y);
          if (hit) void moveHomeItem(item.id, hit.col, hit.row);
        },
      });
    }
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
    return () => observer?.disconnect();
  });

  function openItemMenu(item: Bookmark, x: number, y: number) {
    openContextMenu(x, y, buildLauncherItemMenu({
      address: item.address,
      removable: !isBuiltinHomeAddress(item.address),
      handlers: {
        open: (addr) => props.onOpen(addr),
        rename: (addr) => {
          const found = items().find(i => i.address === addr);
          if (!found) return;
          openDialog("launcher-rename", () => buildLauncherRenameDialog({
            value: homeItemTitle(found),
            save: (title) => { void renameHomeItem(addr, title); closeDialog("launcher-rename"); },
            close: () => closeDialog("launcher-rename"),
          }));
        },
        remove: (addr) => { void removeHomeItem(addr); },
      },
    }));
  }

  function openEmptyMenu(x: number, y: number) {
    openContextMenu(x, y, buildLauncherEmptyMenu({
      gridCols: cols(),
      hasBackground: state().background !== null,
      handlers: {
        setGridCols: (n) => { void setHomeGridCols(n); },
        setBackground: () => openDialog("launcher-background", () => buildLauncherBackgroundDialog({
          current: state().background,
          browse: () => {
            closeDialog("launcher-background");
            void desktopDirectory().then(
              dir => props.onOpen(dir || DEFAULT_FILES_ADDRESS),
              () => props.onOpen(DEFAULT_FILES_ADDRESS),
            );
          },
          close: () => closeDialog("launcher-background"),
        })),
        clearBackground: () => { void setHomeBackground(null); },
      },
    }));
  }

  function onIconPointerDown(item: Bookmark, e: PointerEvent) {
    if (!e.isPrimary) return;
    const el = e.currentTarget as HTMLElement;
    dragSource(e, { kind: "launcherItem", id: item.address }, {
      float: () => el,
      hold: (x, y) => openItemMenu(item, x, y),
    });
  }

  function onGridPointerDown(e: PointerEvent) {
    if (e.target instanceof Element && e.target.closest("[data-launcher-icon]")) return;
    press(e, { hold: (x, y) => openEmptyMenu(x, y) });
  }

  return (
    <div
      class={css.container}
      data-has-bg={bgSrc() ? "yes" : undefined}
      onContextMenu={(e) => {
        if (e.target instanceof Element && e.target.closest("[data-launcher-icon]")) return;
        e.preventDefault();
        openEmptyMenu(e.clientX, e.clientY);
      }}
    >
      <Show when={bgSrc()}>{url => <img class={css.bgImg} src={url()} alt="" />}</Show>

      <div ref={gridEl} class={css.grid} onPointerDown={onGridPointerDown}>
        <div ref={canvasEl} class={css.canvas}>
          <For each={items()}>{(item) => {
            const kind = createMemo(() => homeItemKind(item.address), { name: "LauncherView.itemKind" });
            const pluginName = createMemo(() => {
              const parsed = previewAddress(item.address);
              return parsed?.kind === "plugin" && parsed.name ? parsed.name : null;
            }, { name: "LauncherView.pluginName" });
            const iconUrl = createMemo(
              () => resolveLauncherIcon(item.address, kind(), pluginName() ? pluginIconOf(pluginName()!) : null),
              { name: "LauncherView.iconUrl" },
            );
            const running = createMemo(() => {
              const name = pluginName();
              return !!name && (pluginStateOf(name)?.scripts.some(s => s.running) ?? false);
            }, { name: "LauncherView.pluginRunning" });

            return (
              <div
                ref={(el) => {
                  el.style.setProperty("--col", String(item.col));
                  el.style.setProperty("--row", String(item.row));
                }}
                class={css.appCell}
                data-launcher-icon=""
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
                <div class={css.tileWrap}>
                  <div class={css.tile} data-kind={kind()} data-image={iconUrl() ? "yes" : undefined}>
                    <Show when={iconUrl()} fallback={<CategoryGlyph kind={kind()} />}>{url =>
                      <img class={css.tileImg} src={url()} alt="" draggable={false} />}
                    </Show>
                  </div>
                  <Show when={running()}><span class={css.liveDot} aria-hidden="true" /></Show>
                </div>
                <span class={css.label}>{homeItemTitle(item)}</span>
              </div>
            );
          }}</For>
        </div>
      </div>
    </div>
  );
}
