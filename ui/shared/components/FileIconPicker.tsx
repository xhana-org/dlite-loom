import Search from "@lucide/solid/icons/search";
import X from "@lucide/solid/icons/x";
import { createEffect, createMemo, createSignal, For, onCleanup, Show, untrack } from "solid-js";
import {
  DEFAULT_FILE_RULE,
  DEFAULT_FOLDER_OPEN_RULE,
  DEFAULT_FOLDER_RULE,
  suggestIconPattern,
} from "../fileIconRules.ts";
import { FILE_ICON_CATALOG } from "../icons/fileIconCatalog";
import {
  closeFileIconPicker,
  fileIconPickerTarget,
  fileIconRules,
  removeFileIconRule,
  resolveFileIcon,
  setFileIconRule,
} from "../state/fileIcons";
import { FileIcon } from "./FileIcon";
import * as css from "./FileIconPicker.css";

/** Modal picker for binding a file/folder glob pattern to a catalog icon (`core/policy` `appearance.fileIcons`). */
export function FileIconPicker() {
  const [pattern, setPattern] = createSignal("");
  const [selectedIcon, setSelectedIcon] = createSignal("document");
  const [query, setQuery] = createSignal("");
  const [saving, setSaving] = createSignal(false);
  const [seenIds, setSeenIds] = createSignal<ReadonlySet<string>>(new Set());
  let seenMirror = new Set<string>();

  createEffect(fileIconPickerTarget, req => {
    if (!req) return;
    setPattern(() => req.pattern ?? suggestIconPattern(req.path, req.folder));
    const current = resolveFileIcon(req.path, req.folder, !!req.open);
    setSelectedIcon(() => current);
    setQuery(() => "");
    setSaving(() => false);
    seenMirror = new Set([current]);
    setSeenIds(() => new Set(seenMirror));
  });

  const headingName = () => {
    const req = fileIconPickerTarget();
    if (!req) return "";
    if (req.pattern === DEFAULT_FILE_RULE) return "기본 파일";
    if (req.pattern === DEFAULT_FOLDER_RULE) return "기본 접힌 폴더";
    if (req.pattern === DEFAULT_FOLDER_OPEN_RULE) return "기본 열린 폴더";
    return req.name;
  };

  const filtered = createMemo(() => {
    const q = query().trim().toLowerCase();
    return q ? FILE_ICON_CATALOG.filter(entry => entry.id.toLowerCase().includes(q)) : FILE_ICON_CATALOG;
  }, { name: "FileIconPicker.filtered" });

  let gridEl: HTMLDivElement | undefined;
  let observer: IntersectionObserver | undefined;

  function ensureObserver(): IntersectionObserver | undefined {
    if (observer || !gridEl || typeof IntersectionObserver === "undefined") return observer;
    observer = new IntersectionObserver(
      entries => {
        const newlySeen: string[] = [];
        for (const entry of entries) {
          if (!entry.isIntersecting) continue;
          const id = (entry.target as HTMLElement).dataset.iconId;
          if (id) newlySeen.push(id);
          observer?.unobserve(entry.target);
        }
        if (newlySeen.length > 0) {
          for (const id of newlySeen) seenMirror.add(id);
          setSeenIds(() => new Set(seenMirror));
        }
      },
      { root: gridEl, rootMargin: "120px" },
    );
    return observer;
  }

  function disconnectObserver() {
    observer?.disconnect();
    observer = undefined;
  }

  onCleanup(disconnectObserver);
  createEffect(fileIconPickerTarget, req => {
    if (!req) disconnectObserver();
  });

  const hasExistingRule = () => {
    const key = pattern().trim();
    return Boolean(key && key in fileIconRules());
  };

  async function apply() {
    const key = pattern().trim();
    const icon = selectedIcon();
    if (!key || !icon || saving()) return;
    setSaving(() => true);
    try {
      await setFileIconRule(key, icon);
      closeFileIconPicker();
    } finally {
      setSaving(() => false);
    }
  }

  async function resetRule() {
    const key = pattern().trim();
    if (!key || saving()) return;
    setSaving(() => true);
    try {
      await removeFileIconRule(key);
      closeFileIconPicker();
    } finally {
      setSaving(() => false);
    }
  }

  return (
    <Show when={fileIconPickerTarget()}>
      {req => (
        <div
          class={css.backdrop}
          role="dialog"
          aria-modal="true"
          aria-label="아이콘 변경"
          onClick={e => { if (e.target === e.currentTarget) closeFileIconPicker(); }}
          onKeyDown={e => { if (e.key === "Escape") { e.stopPropagation(); closeFileIconPicker(); } }}
        >
          <div class={css.panel}>
            <div class={css.header}>
              <div class={css.titleGroup}>
                <FileIcon iconId={selectedIcon()} folder={req().folder} open={req().open} class={css.titleIcon} />
                <span class={css.title}>아이콘 변경 — {headingName()}</span>
              </div>
              <div class={css.headerActions}>
                <span class={css.credit}>VS Code Symbols · Miguel Solorio</span>
                <button type="button" class={css.closeBtn} aria-label="닫기" onClick={closeFileIconPicker}>
                  <X aria-hidden="true" />
                </button>
              </div>
            </div>

            <div class={css.body}>
              <div class={css.searchWrap}>
                <Search class={css.searchIcon} aria-hidden="true" />
                <input
                  type="text"
                  class={css.searchInput}
                  placeholder="아이콘 검색 (예: ts, rust, folder…)"
                  value={query()}
                  onInput={e => setQuery(() => e.currentTarget.value)}
                />
              </div>

              <div
                ref={el => { gridEl = el; }}
                class={css.grid}
                role="listbox"
                aria-label="아이콘 목록"
              >
                <For each={filtered()} keyed={entry => entry.id}>
                  {entry => {
                    const id = () => entry().id;
                    const visible = () => seenIds().has(id());
                    return (
                      <button
                        ref={el => {
                          const iconId = untrack(() => entry().id);
                          el.dataset.iconId = iconId;
                          if (!seenMirror.has(iconId)) ensureObserver()?.observe(el);
                        }}
                        type="button"
                        role="option"
                        aria-label={id()}
                        aria-selected={selectedIcon() === id() ? "true" : "false"}
                        data-tip={id()}
                        data-icon-id={id()}
                        class={css.tile}
                        data-selected={selectedIcon() === id() ? "yes" : undefined}
                        onClick={() => setSelectedIcon(() => id())}
                      >
                        <Show when={visible()}>
                          <FileIcon iconId={id()} class={css.tileIcon} />
                        </Show>
                      </button>
                    );
                  }}
                </For>
              </div>

              <div class={css.ruleBox}>
                <div class={css.ruleHeader}>
                  <label class={css.ruleLabel}>적용 규칙</label>
                  <span class={css.selectedBadge}>{selectedIcon()}</span>
                </div>
                <input
                  type="text"
                  class={css.monoInput}
                  placeholder={req().folder ? "예: src 또는 src/" : "예: *.ts 또는 *.css.ts"}
                  value={pattern()}
                  onInput={e => setPattern(() => e.currentTarget.value)}
                  onKeyDown={e => { if (e.key === "Enter") { e.preventDefault(); void apply(); } }}
                />
                <span class={css.hint}>
                  {req().folder
                    ? "폴더 이름만 적으면 해당 폴더만, 뒤에 / 를 붙이면(예: ui/) 하위 폴더까지 함께 바뀌어요."
                    : "예: *.ts, *.css.ts, Cargo.toml — 같은 패턴의 파일 아이콘이 함께 바뀌어요."}
                </span>
              </div>
            </div>

            <div class={css.footer}>
              <Show when={hasExistingRule()}>
                <button type="button" class={css.dangerBtn} disabled={saving()} onClick={() => void resetRule()}>
                  기본값 복원
                </button>
              </Show>
              <div class={css.footerActions}>
                <button type="button" class={css.btn} onClick={closeFileIconPicker}>취소</button>
                <button
                  type="button"
                  class={css.primaryBtn}
                  disabled={!pattern().trim() || saving()}
                  onClick={() => void apply()}
                >
                  적용
                </button>
              </div>
            </div>
          </div>
        </div>
      )}
    </Show>
  );
}
