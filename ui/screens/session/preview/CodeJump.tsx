import { Portal } from "@solidjs/web";
import { createSignal, For, onSettled, Show } from "solid-js";
import { findCode, type CodeFound, type CodeHit, type CodeQuery } from "../../../services/code";
import * as css from "./CodeJump.css";

const TABS: readonly [CodeQuery, string][] = [["definition", "정의"], ["references", "참조"], ["implementations", "구현"]];
const TIER: Record<string, string> = {
  local: "지역", file: "같은 파일", imported: "import한 파일", folder: "같은 폴더", workspace: "전체", importer: "import하는 파일", other: "기타",
};

/** Where a list asks from: the file, the place in it, and where on the screen it opens. */
export interface JumpAsk { path: string; line: number; column: number; x: number; y: number }

/** A place of an answer as a path the preview opens. */
export const placeOf = (found: CodeFound, hit: CodeHit) => `${found.root.replace(/[\\/]+$/, "")}/${hit.file}`;

/** The places a question found, with their lines; another tab asks again. A pick, Esc or a press outside closes it. */
export function CodeJump(props: {
  ask: JumpAsk;
  query: CodeQuery;
  found: CodeFound | null;
  onPick: (file: string, line: number) => void;
  onClose: () => void;
}) {
  let panel!: HTMLDivElement;
  const [query, setQuery] = createSignal(props.query);
  const [found, setFound] = createSignal<CodeFound | null | "loading" | "unsupported">(props.found ?? "loading");
  let asked = 0;
  async function show(next: CodeQuery) {
    setQuery(() => next);
    setFound(() => "loading");
    const mine = ++asked;
    const answer = await findCode(next, props.ask.path, props.ask.line, props.ask.column)
      .catch(error => error === "UNSUPPORTED" ? "unsupported" as const : null);
    if (mine === asked) setFound(() => answer);
  }
  // Below the place asked from, kept on the screen.
  const left = () => Math.max(8, Math.min(props.ask.x, window.innerWidth - Math.min(576, window.innerWidth - 16) - 8));
  const top = () => Math.max(8, Math.min(props.ask.y + 6, window.innerHeight * 0.4));
  onSettled(() => {
    panel.style.left = `${left()}px`;
    panel.style.top = `${top()}px`;
    if (!props.found) void show(props.query);
    const key = (e: KeyboardEvent) => { if (e.key === "Escape") { e.preventDefault(); props.onClose(); } };
    const press = (e: PointerEvent) => { if (!panel.contains(e.target as Node)) props.onClose(); };
    window.addEventListener("keydown", key, true);
    window.addEventListener("pointerdown", press, true);
    return () => { window.removeEventListener("keydown", key, true); window.removeEventListener("pointerdown", press, true); };
  });
  const answer = () => { const f = found(); return f === "loading" || f === "unsupported" ? null : f; };
  return <Portal>
    <div ref={node => { panel = node; }} class={css.panel} role="dialog" aria-label="코드 위치">
      <div class={css.head}>
        <span class={css.name}>{answer()?.name ?? ""}</span>
        <For each={TABS}>{tab =>
          <button type="button" class={css.tab} aria-pressed={query() === tab[0] ? "true" : "false"} onClick={() => void show(tab[0])}>{tab[1]}</button>}
        </For>
      </div>
      <Show when={found() !== "loading"} fallback={<div class={css.note}>찾는 중…</div>}>
        <Show when={answer()?.hits.length ? answer() : null}
          fallback={<div class={css.note}>{found() === "unsupported" ? "이 파일 형식은 코드 탐색을 지원하지 않아요." : "찾지 못했어요."}</div>}>{f =>
          <div class={css.list}>
            <For each={f().hits}>{hit =>
              <button type="button" class={css.item} onClick={() => props.onPick(placeOf(f(), hit), hit.line)}>
                <span class={css.where}><span>{hit.file}:{hit.line + 1}</span><span>{TIER[hit.tier] ?? hit.tier}</span></span>
                <pre class={css.lines}><For each={hit.lines}>{(text, n) =>
                  <div class={hit.first + n() === hit.line ? css.mark : undefined}>{text || " "}</div>}
                </For></pre>
              </button>}
            </For>
            <Show when={f().total > f().hits.length}><div class={css.note}>외 {f().total - f().hits.length}곳</div></Show>
          </div>}
        </Show>
      </Show>
    </div>
  </Portal>;
}
