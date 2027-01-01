import ArrowUp from "@lucide/solid/icons/arrow-up";
import ChevronRight from "@lucide/solid/icons/chevron-right";
import type { JSX } from "@solidjs/web";
import { createEffect, createMemo, For, Show } from "solid-js";
import * as css from "./PathCrumbs.css";

export interface PathCrumb {
  label: string;
  path: string | null;
}

/** Splits a host path into clickable breadcrumb segments starting from "내 PC". */
export function crumbsOf(raw: string | null): PathCrumb[] {
  const list: PathCrumb[] = [{ label: "내 PC", path: null }];
  if (!raw) return list;

  const trimmed = raw.replace(/[\\/]+$/, "");
  const winDrive = /^([A-Za-z]:)(?:[\\/](.*))?$/.exec(trimmed);
  if (winDrive) {
    const drive = winDrive[1]!;
    list.push({ label: drive, path: drive + "\\" });
    const rest = winDrive[2] ? winDrive[2].split(/[\\/]+/).filter(Boolean) : [];
    let acc = drive;
    for (const part of rest) {
      acc += "\\" + part;
      list.push({ label: part, path: acc });
    }
    return list;
  }

  if (raw.startsWith("/")) {
    list.push({ label: "/", path: "/" });
    const rest = trimmed.slice(1).split("/").filter(Boolean);
    let acc = "";
    for (const part of rest) {
      acc += "/" + part;
      list.push({ label: part, path: acc });
    }
    return list;
  }

  list.push({ label: raw, path: raw });
  return list;
}

/** Up-button + horizontally scrollable breadcrumb path bar shared by folder browsers. */
export function PathCrumbs(props: {
  path: string | null;
  parent: string | null;
  disabled?: boolean;
  class?: string;
  trailing?: JSX.Element;
  onNavigate: (path: string | null) => void;
}) {
  const crumbs = createMemo(() => crumbsOf(props.path), { name: "PathCrumbs.crumbs" });
  let navEl!: HTMLElement;

  createEffect(() => props.path, () => {
    if (navEl) navEl.scrollLeft = navEl.scrollWidth;
  });

  return (
    <div class={props.class ? `${css.bar} ${props.class}` : css.bar}>
      <button
        type="button"
        class={css.up}
        aria-label="상위 폴더"
        data-tip="상위 폴더"
        disabled={props.path === null || props.disabled}
        onClick={() => props.onNavigate(props.parent)}
      >
        <ArrowUp aria-hidden="true" />
      </button>
      <nav ref={navEl} class={css.crumbs} aria-label="현재 경로">
        <For each={crumbs()} keyed={crumb => crumb.path}>
          {(crumb, index) => {
            const isLast = () => index() === crumbs().length - 1;
            return (
              <>
                <Show when={index() > 0}>
                  <ChevronRight class={css.sep} aria-hidden="true" />
                </Show>
                <button
                  type="button"
                  class={css.crumb}
                  data-current={isLast() ? "yes" : undefined}
                  disabled={props.disabled || isLast()}
                  onClick={() => props.onNavigate(crumb().path)}
                >
                  {crumb().label}
                </button>
              </>
            );
          }}
        </For>
      </nav>
      {props.trailing}
    </div>
  );
}
