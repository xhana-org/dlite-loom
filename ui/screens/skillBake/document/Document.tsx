import { createEffect, createMemo, createSignal, For, Match, onSettled, Show, Switch } from "solid-js";
import type { JSX } from "@solidjs/web";
import GripVertical from "@lucide/solid/icons/grip-vertical";
import BookOpen from "@lucide/solid/icons/book-open";
import MessagesSquare from "@lucide/solid/icons/messages-square";
import ListChecks from "@lucide/solid/icons/list-checks";
import Sparkles from "@lucide/solid/icons/sparkles";
import Terminal from "@lucide/solid/icons/terminal";
import Puzzle from "@lucide/solid/icons/puzzle";
import AlignLeft from "@lucide/solid/icons/text-align-start";
import Plus from "@lucide/solid/icons/plus";
import RotateCcw from "@lucide/solid/icons/rotate-ccw";
import { AUTO_SLOTS, bake, type AutoSlot, type Result, type TextBlock, type Words } from "../../../services/bake";
import { work as w } from "../state/workspaceStore";
import { at, idOf } from "../state/graph";
import { defaultBlocksFor, slotWords } from "../state/blockTemplates";
import { shown } from "../state/words";
import { instructionLabel } from "../state/blocks";
import { dragSource, dropZone } from "../../../shared/interactions/drag";
import * as css from "./Document.css";
import { PluginListPage, PluginPage } from "./PluginPage";
import { shownWorkspace } from "../../../shared/state/presets";
import { pluginsOf } from "../../../shared/state/pins";
import { RoleModels } from "./RoleModels";
import { SystemPage } from "./SystemPage";
import { isSystemNode } from "../../../shared/state/systemNodes";
import { NODE_KINDS } from "../../../shared/nodeKinds";
import { checkId, commitId, ID_RULE } from "../state/idInput";

const slotLabels: Record<AutoSlot, string> = {
  skills: "스킬",
  docs: "참조 문서",
  commands: "CLI 명령",
  plugins: "플러그인",
  communication: "통신",
  instructions: "기능 스택",
};

const slotIcons: Record<AutoSlot, () => JSX.Element> = {
  skills: () => <Sparkles />,
  docs: () => <BookOpen />,
  commands: () => <Terminal />,
  plugins: () => <Puzzle />,
  communication: () => <MessagesSquare />,
  instructions: () => <ListChecks />,
};

function Editor(props: { id: string }) {
  const preview = () => w.state.session.mode === "preview";
  /** The entry node is the starting point: no parent document reads its description. */
  const entry = () => w.page?.kind === "Entry";
  const [result, setResult] = createSignal<Result | undefined>();
  const [error, setError] = createSignal("");
  /** The reset was pressed once: what is written here goes only on a second press. */
  const [resetting, setResetting] = createSignal(false);
  let revision = 0;

  /** The English view writes each field's translation; the text stays the truth, so a field with no text has
   * nothing to translate, and the blocks' order is set in the text view. */
  const showingEnglish = () => w.english;
  const untranslatable = (field: Words | undefined) => showingEnglish() && !field?.text.trim();
  /** A field in the language shown: its text, or the English it holds. */
  const text = (field: Words | undefined) => (showingEnglish() ? field?.en ?? "" : shown(field));
  const hint = (own: string) => (showingEnglish() ? "번역 없음" : own);
  const description = () => { const n = w.page; return n && "node" in n && "description" in n.node ? n.node.description : undefined; };
  /** Whether a field's text moved past its English, as skill_bake judges it: agents read its text. */
  const stale = (field: "description" | number | AutoSlot) =>
    (result()?.stale ?? []).some((s) => (s === "description" ? field === s : field === s.block));
  const STALE = "원문이 바뀌어 영문과 맞지 않습니다. 영문을 고치기 전까지 원문으로 주입됩니다.";
  const blocks = createMemo<TextBlock[]>(() => {
    const n = w.page;
    if (!n || !("node" in n)) return [];
    return n.node.blocks?.length ? n.node.blocks : defaultBlocksFor(n.kind);
  });

  /** Moves the block at `from` to `to` (its index after the move) and keeps the handle focused. */
  function place(from: number, to: number) {
    if (from < 0 || to === from) return;
    w.moveBlock(from, to);
    queueMicrotask(() => document.querySelector<HTMLElement>(`[data-handle="${to}"]`)?.focus());
  }

  /** A Notion-style block row: a six-dot handle to drag (or arrow-key) it, its fixed heading with a muted note, and its tools.
   * A block is known by its place in the node, so its place is its handle; what is injected follows them and stays put. */
  function Shell(props: { place: number | AutoSlot; label: string; icon: JSX.Element; head: JSX.Element; tools?: JSX.Element; children: JSX.Element }) {
    return (
      <div class={css.block} role="group" aria-label={props.label} data-drag-id={typeof props.place === "number" ? String(props.place) : undefined}
        data-stale={stale(props.place) ? "" : undefined} title={stale(props.place) ? STALE : undefined}>
        <Show when={typeof props.place === "number" ? { index: props.place } : undefined}>{at =>
          <button type="button" class={css.handle} data-handle={String(at().index)}
            aria-label={`${props.label} 블록 이동 (위·아래 화살표)`}
            onPointerDown={(e) => dragSource(e, { kind: "docBlock", id: String(at().index) })}
            onKeyDown={(e) => {
              const { index } = at();
              if (e.key === "ArrowUp" && index > 0) { e.preventDefault(); place(index, index - 1); }
              if (e.key === "ArrowDown" && index < blocks().length - 1) { e.preventDefault(); place(index, index + 1); }
            }}>
            <GripVertical />
          </button>}
        </Show>
        <div class={css.blockHead}>
          <span class={css.icon} aria-hidden="true">{props.icon}</span>
          {props.head}
          <Show when={props.tools}><div class={css.actions}>{props.tools}</div></Show>
        </div>
        {props.children}
      </div>
    );
  }

  function openDocument(target: string) {
    if (!at(w.state.preset, target)) return;
    w.send({ type: "select", id: target });
    w.send({ type: "edit" });
  }

  async function refresh() {
    const id = props.id;
    const ticket = ++revision;
    const preset = w.capture();
    if (!at(preset, id)) return;
    try {
      const next = await bake(w.presetKey(), preset, id, shownWorkspace()?.id);
      if (ticket !== revision || w.page?.path !== id) return;
      setResult(() => next);
      setError(() => (next?.issues.length ? "연결 또는 문서 값을 확인하세요" : ""));
    } catch {
      if (ticket === revision) setError(() => "문서를 불러올 수 없습니다.");
    }
  }

  createEffect(() => [w.state.revision, preview(), shownWorkspace()?.id, pluginsOf(props.id).join()], () => {
    const timer = setTimeout(() => void refresh(), 50);
    return () => clearTimeout(timer);
  });
  onSettled(() => {
    void refresh();
    return () => { revision++; };
  });

  return <>
    <div class={[css.bar, css.docBar]}>
      <strong class={[css.grow, css.readPath]}>{result()?.read ?? ""}</strong>
      <Show when={error()}><span role="alert" class={css.errorText}>{error()}</span></Show>
      <div class={css.barControls}>
        <Show when={!preview() && !showingEnglish() && w.original()}>
          <button type="button" class={css.tool} title="이 문서의 설명과 블록을 앱의 기본값으로 되돌립니다. 설정, 스택, 연결은 그대로입니다."
            onBlur={() => setResetting(() => false)}
            onClick={() => {
              if (resetting()) w.resetPage();
              setResetting((was) => !was);
            }}><RotateCcw /> {resetting() ? "고친 내용이 사라집니다. 리셋할까요?" : "리셋"}</button>
        </Show>
        <Show when={!preview()}>
          <div role="group" aria-label="표시 언어" class={css.toggle} data-second={showingEnglish() ? "true" : "false"}>
            <button type="button" aria-pressed={showingEnglish() ? "false" : "true"} onClick={() => w.showEnglish(false)}>원문</button>
            <button type="button" aria-pressed={showingEnglish() ? "true" : "false"} onClick={() => w.showEnglish(true)}>EN</button>
          </div>
        </Show>
        <div role="group" aria-label="문서 보기" class={css.toggle} data-second={preview() ? "true" : "false"}>
          <button type="button" aria-pressed={preview() ? "false" : "true"} onClick={() => w.send({ type: "edit" })}>블록뷰</button>
          <button type="button" aria-pressed={preview() ? "true" : "false"}
            onClick={() => { w.send({ type: "preview" }); void refresh(); }}>미리보기</button>
        </div>
      </div>
    </div>

    <div class={css.bodyWrap}>
      <Show when={preview()}>
        <div class={css.paper} aria-label="미리보기">{result()?.text ?? ""}</div>
      </Show>

      <div hidden={preview()} class={css.paper}>
        <div class={css.stack} ref={(el) => dropZone(el, "docBlocks", {
          onDrop: (item, at) => place(Number(item.id), at),
        })}>
        <div class={css.pageInfo} role="group" aria-label="문서 정보">
          <div class={css.metaField}>
            <div class={css.metaLabel}>
              <span>{entry() ? "진입점" : "노드 이름"}</span>
              <span class={css.metaHint}>
                {entry() ? "작업을 분배하는 루트 노드" : <>에이전트가 <code>xhana read</code>로 참조하는 식별자</>}
              </span>
            </div>
            <input class={css.titleInput} aria-label="문서 이름" placeholder="이름" data-tip={ID_RULE}
              readonly={showingEnglish() || entry()} value={idOf(props.id)}
              onInput={(e) => checkId(e.currentTarget, props.id)}
              onChange={(e) => commitId(e.currentTarget, props.id)}
              onKeyDown={(e) => { if (!e.isComposing && e.key === "Enter") e.currentTarget.blur(); }} />
          </div>
          <Show when={!entry()}>
            <div class={css.metaField}>
              <div class={css.metaLabel}>
                <span>읽기 기준</span>
                <span class={css.metaHint}>상위 에이전트가 이 문서를 언제 읽을지 판단하는 한 줄 안내</span>
              </div>
              <input class={css.descriptionInput} aria-label="문서 설명" placeholder={hint("이 문서를 언제 읽어야 하는지 한 줄로 적어주세요")}
                data-stale={stale("description") ? "" : undefined} title={stale("description") ? STALE : undefined}
                readonly={untranslatable(description())}
                value={text(description())}
                onInput={(e) => w.describe(e.currentTarget.value)} />
            </div>
          </Show>
        </div>

        <For each={blocks()}>
          {(block, index) => {
            const remove = <Show when={!showingEnglish()}>
              <button type="button" class={css.tool} onClick={() => w.removeBlock(index())}>삭제</button>
            </Show>;
            return (
              <Shell place={index()} label={text(block.title) || "본문"} icon={<AlignLeft />} tools={remove}
                head={<input class={css.headingInput} aria-label="블록 제목" placeholder={hint("제목 (없으면 본문만)")}
                  readonly={untranslatable(block.title)} value={text(block.title)}
                  onInput={(e) => w.updateBlock(index(), { title: e.currentTarget.value })} />}>
                <textarea class={css.textarea} aria-label="블록 본문" placeholder={hint("내용을 입력하세요")} spellcheck={false}
                  readonly={untranslatable(block.body)} value={text(block.body)}
                  onInput={(e) => w.updateBlock(index(), { body: e.currentTarget.value })} />
              </Shell>
            );
          }}
        </For>
        <For each={AUTO_SLOTS}>
          {(slot) => {
            const items = () => result()?.slots[slot] ?? [];
            const title = () => slotWords(slot)?.title ?? slot;
            return (
              <Show when={items().length > 0}>
                <Shell place={slot} label={title()}
                  icon={slotIcons[slot]()}
                  head={<>
                    <span class={css.heading}>{title()}</span>
                    <span class={css.hint}>{slotLabels[slot]} · 자동 주입됨</span>
                  </>}>
                  <div class={css.itemList}>
                  <For each={items()} keyed={false}>
                    {(item) => {
                      const label = () => instructionLabel(item().kind);
                      const itemTone = () => {
                        const target = item().target;
                        if (target) {
                          const kind = at(w.state.preset, target)?.kind;
                          if (kind) return NODE_KINDS[kind].tone;
                        }
                        if (slot === "commands") return NODE_KINDS.Command.tone;
                        if (slot === "plugins") return NODE_KINDS.PluginDoc.tone;
                        return "accent";
                      };
                      const linked = () => {
                        const h = w.hovered;
                        if (!h || h.source !== "graph") return false;
                        const target = item().target;
                        if (!target) return false;
                        const hoveredNode = at(w.state.preset, h.path);
                        return target === h.path
                          || (slot === "plugins" && hoveredNode?.kind === "Plugin")
                          || (slot === "commands" && hoveredNode?.kind === "Command" && target.startsWith(h.path + "."));
                      };
                      return (
                        <div class={css.blockItem}
                          data-tone={itemTone()}
                          data-linked={linked() ? "true" : undefined}
                          onPointerEnter={() => { const target = item().target; if (target) w.hover(target, "doc"); }}
                          onPointerLeave={() => {
                            const target = item().target;
                            if (target && w.hovered?.source === "doc" && w.hovered.path === target) w.hover(null);
                          }}
                          onDblClick={() => { const target = item().target; if (target) openDocument(target); }}>
                          <Show when={label()}>{value => <span class={css.language}>{value()}</span>}</Show>
                          {item().text}
                        </div>
                      );
                    }}
                  </For>
                  </div>
                </Shell>
              </Show>
            );
          }}
        </For>
      </div>
      </div>
      <Show when={!preview() && !showingEnglish()}>
        <button type="button" class={css.addBlockFab} aria-label="본문 블록 추가" data-tip="본문 블록 추가"
          onClick={() => w.addBlock()}>
          <Plus aria-hidden="true" />
        </button>
      </Show>
    </div>
  </>;
}

export function Document() {
  return <Show when={w.page?.path} keyed fallback={<p>그래프에 노드를 추가하세요.</p>}>
    {(id) => <Switch fallback={<Editor id={id} />}>
      <Match when={isSystemNode(id)}><SystemPage path={id} /></Match>
      <Match when={w.page?.kind === "Model"}><RoleModels /></Match>
      <Match when={w.page?.kind === "Command"}><p class={css.hint}>속성에서 편집할 문서를 고르세요.</p></Match>
      <Match when={w.page?.kind === "Plugin"}><PluginListPage path={id} /></Match>
      <Match when={w.page?.kind === "PluginDoc"}><PluginPage path={id} /></Match>
    </Switch>}
  </Show>;
}
