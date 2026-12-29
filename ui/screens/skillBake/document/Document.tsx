import { createEffect, createMemo, createSignal, For, Match, onSettled, Show, Switch } from "solid-js";
import type { JSX } from "@solidjs/web";
import GripVertical from "@lucide/solid/icons/grip-vertical";
import Users from "@lucide/solid/icons/users";
import BookOpen from "@lucide/solid/icons/book-open";
import MessagesSquare from "@lucide/solid/icons/messages-square";
import ListChecks from "@lucide/solid/icons/list-checks";
import Terminal from "@lucide/solid/icons/terminal";
import Puzzle from "@lucide/solid/icons/puzzle";
import AlignLeft from "@lucide/solid/icons/text-align-start";
import Pencil from "@lucide/solid/icons/pencil";
import Plus from "@lucide/solid/icons/plus";
import RotateCcw from "@lucide/solid/icons/rotate-ccw";
import { bake, isAuto, type AutoSlot, type Block, type Result, type Words } from "../../../services/bake";
import { work as w } from "../state/workspaceStore";
import { at, idOf } from "../state/graph";
import { defaultBlocksFor, slotWords } from "../state/blockTemplates";
import { shown } from "../state/words";
import { instructionLabel } from "../state/blocks";
import { dragSource, dropZone } from "../../../shared/interactions/drag";
import * as css from "./Document.css";
import { PluginPage } from "./PluginPage";
import { shownWorkspace } from "../../../shared/state/presets";
import { pluginsOf } from "../../../shared/state/pins";
import { RoleModels } from "./RoleModels";
import { SystemPage } from "./SystemPage";
import { isSystemNode } from "../../../shared/state/systemNodes";
import { NODE_KINDS } from "../../../shared/nodeKinds";
import { checkId, commitId, ID_RULE } from "../state/idInput";

const slotLabels: Record<AutoSlot, string> = {
  roles: "역할 목록",
  references: "참조 문서",
  commands: "CLI 명령",
  plugins: "플러그인",
  communication: "통신",
  instructions: "기능 스택",
};

const slotIcons: Record<AutoSlot, () => JSX.Element> = {
  roles: () => <Users />,
  references: () => <BookOpen />,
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
  let revision = 0;

  /** The English view writes each field's translation; the text stays the truth, so a field with no text has
   * nothing to translate, and the blocks' order and headings are set in the text view. */
  const showingEnglish = () => w.english;
  const untranslatable = (field: Words | undefined) => showingEnglish() && !field?.text.trim();
  /** A field in the language shown: its text, or the English it holds. */
  const text = (field: Words | undefined) => (showingEnglish() ? field?.en ?? "" : shown(field));
  const hint = (own: string) => (showingEnglish() ? "번역 없음" : own);
  const description = () => { const n = w.page; return n && "node" in n && "description" in n.node ? n.node.description : undefined; };
  /** Whether a field's text moved past its English, as skill_bake judges it: agents read its text. */
  const stale = (field: "description" | number) =>
    (result()?.stale ?? []).some((s) => (s === "description" ? field === s : field === s.block));
  const STALE = "원문이 바뀌어 영문과 맞지 않습니다. 영문을 고치기 전까지 원문으로 주입됩니다.";
  const blocks = createMemo<Block[]>(() => {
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
   * A block is known by its place in the node, so its place is its handle. */
  function Shell(props: { index: number; label: string; icon: JSX.Element; head: JSX.Element; tools?: JSX.Element; children: JSX.Element }) {
    return (
      <div class={css.block} role="group" aria-label={props.label} data-drag-id={String(props.index)}
        data-stale={stale(props.index) ? "" : undefined} title={stale(props.index) ? STALE : undefined}>
        <button type="button" class={css.handle} data-handle={String(props.index)}
          aria-label={`${props.label} 블록 이동 (위·아래 화살표)`}
          onPointerDown={(e) => dragSource(e, { kind: "docBlock", id: String(props.index) })}
          onKeyDown={(e) => {
            if (e.key === "ArrowUp" && props.index > 0) { e.preventDefault(); place(props.index, props.index - 1); }
            if (e.key === "ArrowDown" && props.index < blocks().length - 1) { e.preventDefault(); place(props.index, props.index + 1); }
          }}>
          <GripVertical />
        </button>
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
          // 화면의 자리(at)를 데이터의 자리로 — 비어서 그리지 않는 자동 블록이 사이에 있을 수 있다.
          onDrop: (item, at, ids) => {
            const order = blocks().map((_, i) => String(i));
            const others = ids.filter((id) => id !== item.id);
            const without = order.filter((id) => id !== item.id);
            const to = at < others.length ? without.indexOf(others[at]!) : without.indexOf(others.at(-1)!) + 1;
            place(order.indexOf(item.id), to);
          },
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
            if (!isAuto(block)) {
              const body = () => text(block.body);
              const remove = <Show when={!showingEnglish()}>
                <button type="button" class={css.tool} onClick={() => w.removeBlock(index())}>삭제</button>
              </Show>;
              const bodyField = <textarea class={css.textarea} aria-label="블록 본문" placeholder={hint("내용을 입력하세요")} spellcheck={false}
                readonly={untranslatable(block.body)} value={body()}
                onInput={(e) => w.updateBlock(index(), { body: e.currentTarget.value })} />;
              return (
                <Shell index={index()} label={text(block.title) || "본문"} icon={<AlignLeft />} tools={remove}
                  head={<input class={css.headingInput} aria-label="블록 제목" placeholder={hint("제목 (없으면 본문만)")}
                    readonly={untranslatable(block.title)} value={text(block.title)}
                    onInput={(e) => w.updateBlock(index(), { title: e.currentTarget.value })} />}>
                  {bodyField}
                </Shell>
              );
            }
            const items = () => result()?.slots[block.slot] ?? [];
            const def = () => {
              const n = w.page;
              if (!n) return undefined;
              const d = w.shippedBlock(n.path, block, n.kind);
              return d && isAuto(d) ? d : undefined;
            };
            const lead = () => slotWords(block.slot)?.description ?? "";
            const title = () => text(block.title) || slotWords(block.slot)?.title || block.slot;
            const bundled = () => shown(def()?.description);
            const [guideOpen, setGuideOpen] = createSignal(false);
            const [draft, setDraft] = createSignal("");
            let guideField: HTMLTextAreaElement | undefined;
            const guide = () => text(block.description) || lead();
            function toggleGuide() {
              const open = !guideOpen();
              if (open) setDraft(() => guide());
              setGuideOpen(() => open);
              if (open) setTimeout(() => guideField?.focus());
            }
            function resetGuide() {
              w.resetGuide(index());
              setDraft(() => bundled() || lead());
            }
            return (
              <Show when={items().length > 0}>
                <Shell index={index()} label={title()}
                  icon={slotIcons[block.slot]()}
                  head={<>
                    <span class={css.heading}>{title()}</span>
                    <span class={css.hint}>{slotLabels[block.slot]} · 자동 주입됨</span>
                    <button type="button" class={css.tool} aria-expanded={guideOpen() ? "true" : "false"}
                      aria-label="안내 설명 편집" title="안내 설명 편집"
                      onClick={() => toggleGuide()}><Pencil /></button>
                  </>}>
                  <Show when={guideOpen()}>
                    <div class={css.guide} role="region" aria-label="안내 설명">
                      <div class={css.guideHead}>
                        <span class={css.hint}>항목 앞에 들어가는 안내 설명 · 자동 저장 · 비우면 기본 설명</span>
                        <div class={css.guideActions}>
                          <button type="button" class={css.tool} disabled={showingEnglish() || shown(block.description) === bundled()}
                            onClick={resetGuide}><RotateCcw /> 리셋</button>
                        </div>
                      </div>
                      <textarea ref={guideField} class={css.textarea} aria-label="안내 설명" spellcheck={false}
                        placeholder={lead()} readonly={untranslatable(block.description)}
                        value={showingEnglish() ? guide() : draft()}
                        onInput={(e) => {
                          setDraft(() => e.currentTarget.value);
                          w.updateBlock(index(), { description: e.currentTarget.value });
                        }} />
                    </div>
                  </Show>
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
                        if (block.slot === "commands") return NODE_KINDS.Command.tone;
                        if (block.slot === "plugins") return NODE_KINDS.PluginDoc.tone;
                        return "accent";
                      };
                      const linked = () => {
                        const h = w.hovered;
                        if (!h || h.source !== "graph") return false;
                        const target = item().target;
                        if (!target) return false;
                        const hoveredNode = at(w.state.preset, h.path);
                        return target === h.path
                          || (block.slot === "commands" && hoveredNode?.kind === "Command" && target.startsWith("commands."));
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
      <Match when={w.page?.kind === "PluginDoc"}><PluginPage path={id} /></Match>
    </Switch>}
  </Show>;
}
