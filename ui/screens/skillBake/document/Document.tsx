import { createEffect, createMemo, createSignal, For, onSettled, Show } from "solid-js";
import type { JSX } from "@solidjs/web";
import GripVertical from "@lucide/solid/icons/grip-vertical";
import Users from "@lucide/solid/icons/users";
import BookOpen from "@lucide/solid/icons/book-open";
import MessagesSquare from "@lucide/solid/icons/messages-square";
import Cpu from "@lucide/solid/icons/cpu";
import ListChecks from "@lucide/solid/icons/list-checks";
import AlignLeft from "@lucide/solid/icons/text-align-start";
import LetterText from "@lucide/solid/icons/text-initial";
import Pencil from "@lucide/solid/icons/pencil";
import RotateCcw from "@lucide/solid/icons/rotate-ccw";
import { bake, seedWords, type AutoBlock, type AutoSlot, type Block, type Result, type SeedWords } from "../../../services/bake";
import { work as w } from "../state/workspaceStore";
import { defaultBlocksFor } from "../state/blockTemplates";
import { instructionLabel } from "../state/blocks";
import { buildAskAiPrompt } from "./askAi";
import * as css from "./Document.css";
import { Catalog } from "./Catalog";

const slotLabels: Record<AutoSlot, string> = {
  roles: "역할 목록",
  references: "참조 문서",
  communication: "통신",
  models: "모델 규칙",
  instructions: "기능 스택",
};

const slotIcons: Record<AutoSlot, () => JSX.Element> = {
  roles: () => <Users />,
  references: () => <BookOpen />,
  communication: () => <MessagesSquare />,
  models: () => <Cpu />,
  instructions: () => <ListChecks />,
};

/** skill_bake's words per language, fetched once: heading keys and slot lead-ins. */
const [locales, setLocales] = createSignal<Record<string, SeedWords>>({});
let wordsAsked = false;
function askWords() {
  if (wordsAsked) return;
  wordsAsked = true;
  seedWords().then((d) => setLocales(() => d), () => { wordsAsked = false; });
}
/** The words in the document's language. */
const words = (): SeedWords => locales()[w.state.lang] ?? { headings: {}, slotDescriptions: {} };
/** The words an app-made heading key shows; anything else (words from an older file) shows as written. */
const headingText = (key: string) => words().headings[key] ?? key;

function Editor() {
  const id = w.state.session.document;
  const preview = () => w.state.session.mode === "preview";
  /** The entry node is the starting point: no parent document reads its description. */
  const entry = () => w.node?.kind === "Entry";
  const [result, setResult] = createSignal<Result | undefined>();
  const [error, setError] = createSignal("");
  const [copied, setCopied] = createSignal(false);
  const [importOpen, setImportOpen] = createSignal(false);
  const [importText, setImportText] = createSignal("");
  const [importError, setImportError] = createSignal("");
  const [dragFrom, setDragFrom] = createSignal<number | undefined>();
  const [dropAt, setDropAt] = createSignal<number | undefined>();
  let fileInput: HTMLInputElement | undefined;
  let revision = 0;

  askWords();
  const blocks = createMemo<Block[]>(() => {
    const n = w.node;
    if (!n) return [];
    return n.blocks?.length ? n.blocks : defaultBlocksFor(n.kind, !!n.yaml);
  });

  /** Moves the block at `from` so it lands before the block now at `insertAt` (0…length). */
  function moveTo(from: number, insertAt: number) {
    const to = insertAt > from ? insertAt - 1 : insertAt;
    if (to === from) return;
    const id = blocks()[from]?.id;
    w.moveBlock(from, to);
    queueMicrotask(() => document.querySelector<HTMLElement>(`[data-handle="${id}"]`)?.focus());
  }

  function endDrag() {
    setDragFrom(() => undefined);
    setDropAt(() => undefined);
  }

  /** A Notion-style block row: a six-dot handle to drag (or arrow-key) it, its fixed heading with a muted note, and its tools. */
  function Shell(props: { block: Block; index: number; label: string; icon: JSX.Element; head: JSX.Element; tools?: JSX.Element; children: JSX.Element }) {
    let row: HTMLDivElement | undefined;
    return (
      <div ref={row} class={css.block} role="group" aria-label={props.label}
        data-dragging={dragFrom() === props.index ? "true" : undefined}
        data-drop={dropAt() === props.index ? "before" : dropAt() === props.index + 1 && props.index === blocks().length - 1 ? "after" : undefined}
        onDragOver={(e) => {
          if (dragFrom() === undefined) return;
          e.preventDefault();
          const box = e.currentTarget.getBoundingClientRect();
          setDropAt(() => props.index + (e.clientY > box.top + box.height / 2 ? 1 : 0));
        }}
        onDrop={(e) => {
          e.preventDefault();
          const from = dragFrom(), at = dropAt();
          endDrag();
          if (from !== undefined && at !== undefined) moveTo(from, at);
        }}>
        <button type="button" class={css.handle} draggable="true" data-handle={props.block.id}
          aria-label={`${props.label} 블록 이동 (위·아래 화살표)`}
          onDragStart={(e) => {
            setDragFrom(() => props.index);
            e.dataTransfer?.setData("text/plain", props.block.id);
            if (e.dataTransfer) e.dataTransfer.effectAllowed = "move";
            if (row) e.dataTransfer?.setDragImage(row, 16, 16);
          }}
          onDragEnd={endDrag}
          onKeyDown={(e) => {
            if (e.key === "ArrowUp" && props.index > 0) { e.preventDefault(); moveTo(props.index, props.index - 1); }
            if (e.key === "ArrowDown" && props.index < blocks().length - 1) { e.preventDefault(); moveTo(props.index, props.index + 2); }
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
    if (!w.state.project.nodes.some((n) => n.id === target)) return;
    w.send({ type: "select", id: target });
    w.send({ type: "edit" });
  }

  async function refresh() {
    const ticket = ++revision;
    const project = w.capture().project;
    if (!project.nodes.some((n) => n.id === id)) return;
    try {
      const next = await bake(project, id);
      if (ticket !== revision || w.node?.id !== id) return;
      setResult(() => next);
      setError(() => (next?.issues.length ? "연결 또는 문서 값을 확인하세요" : ""));
    } catch {
      if (ticket === revision) setError(() => "문서를 불러올 수 없습니다.");
    }
  }

  createEffect(() => [w.state.revision, preview()], () => {
    const timer = setTimeout(() => void refresh(), 50);
    return () => clearTimeout(timer);
  });
  onSettled(() => {
    void refresh();
    return () => { revision++; };
  });

  async function copyForAi() {
    const node = w.node;
    if (!node) return;
    try {
      await navigator.clipboard.writeText(buildAskAiPrompt(node));
      setCopied(() => true);
      setTimeout(() => setCopied(() => false), 1500);
    } catch {
      setError(() => "클립보드에 복사하지 못했습니다.");
    }
  }

  function applyImport() {
    const issue = w.applyNodeJson(importText());
    if (issue) {
      setImportError(() => issue);
      return;
    }
    setImportError(() => "");
    setImportText(() => "");
    setImportOpen(() => false);
  }

  async function loadJsonFile(file?: File) {
    if (!file) return;
    setImportText(() => "");
    const text = await file.text();
    setImportText(() => text);
    setImportError(() => "");
  }

  return <>
    <div class={css.bar}>
      <strong class={css.grow}>{w.node?.path}</strong>
      <Show when={error()}><span role="alert" class={css.errorText}>{error()}</span></Show>
      <Show when={!preview()}>
        <button type="button" onClick={() => w.addBlock()}>＋ 본문 블록</button>
        <button type="button" onClick={() => void copyForAi()}>
          {copied() ? "복사됨" : "AI에게 묻기"}
        </button>
        <button type="button" onClick={() => { setImportOpen((v) => !v); setImportError(() => ""); }}>
          JSON 적용
        </button>
      </Show>
      <div role="group" aria-label="문서 보기" class={css.toggle} data-preview={preview() ? "true" : "false"}>
        <button aria-pressed={preview() ? "false" : "true"} onClick={() => w.send({ type: "edit" })}>블록뷰</button>
        <button aria-pressed={preview() ? "true" : "false"}
          onClick={() => { w.send({ type: "preview" }); void refresh(); }}>미리보기</button>
      </div>
    </div>

    <Show when={preview()}>
      <div class={css.paper} aria-label="미리보기">{result()?.text ?? ""}</div>
    </Show>

    <div hidden={preview()} class={css.paper}>
      <Show when={importOpen()}>
        <div class={css.importBox} role="region" aria-label="AI JSON 적용">
          <div class={css.blockHead}>
            <span class={css.hint}>AI 응답 JSON 붙여넣기 또는 파일 열기</span>
            <div class={css.importActions}>
              <input ref={fileInput} type="file" accept=".json,application/json" hidden
                onChange={(e) => void loadJsonFile(e.currentTarget.files?.[0])} />
              <button type="button" class={css.tool} onClick={() => fileInput?.click()}>파일 선택</button>
              <button type="button" class={css.tool} onClick={applyImport}>적용</button>
              <button type="button" class={css.tool} onClick={() => setImportOpen(() => false)}>취소</button>
            </div>
          </div>
          <textarea class={css.code} rows={6} spellcheck={false}
            placeholder='{"name": "...", "description": "...", "blocks": [...]}'
            value={importText()}
            onInput={(e) => setImportText(() => e.currentTarget.value)} />
          <Show when={importError()}>
            <span role="alert" class={css.errorText}>{importError()}</span>
          </Show>
        </div>
      </Show>

      <div class={css.stack}>
        <div class={css.pageInfo} role="group" aria-label="문서 정보">
          <div class={css.titleRow}>
            <input class={css.titleInput} aria-label="문서 제목" placeholder="문서 제목"
              value={w.node?.name ?? ""}
              onInput={(e) => w.rename(e.currentTarget.value)} />
            <span class={css.hint}>{entry() ? "작업을 분배하는 진입점 노드" : "상위 문서에 주입되는 제목과 설명"}</span>
          </div>
          <Show when={!entry()}>
            <input class={css.descriptionInput} aria-label="문서 설명" placeholder="상위 문서에 표시될 한 줄 설명"
              value={w.node?.description ?? ""}
              onInput={(e) => w.patch({ description: e.currentTarget.value })} />
          </Show>
        </div>

        <For each={blocks()}>
          {(block, index) => {
            if (block.kind === "text") {
              const remove = <button type="button" class={css.tool} onClick={() => w.removeBlock(block.id)}>삭제</button>;
              return (
                <Show when={block.custom} fallback={
                  <Shell block={block} index={index()} label={headingText(block.heading) || "본문"} icon={<AlignLeft />} tools={remove}
                    head={<>
                      <span class={css.heading}>{headingText(block.heading) || "본문"}</span>
                    </>}>
                    <textarea class={css.textarea} aria-label="블록 본문" placeholder="내용을 입력하세요" spellcheck={false}
                      value={block.body}
                      onInput={(e) => w.updateBlock(block.id, { body: e.currentTarget.value })} />
                  </Shell>
                }>
                  <Shell block={block} index={index()} label={block.heading || "새 블록"} icon={<LetterText />} tools={remove}
                    head={<>
                      <input class={css.headingInput} aria-label="블록 제목" placeholder="제목"
                        value={block.heading}
                        onInput={(e) => w.updateBlock(block.id, { heading: e.currentTarget.value })} />
                      <input class={css.noteInput} aria-label="블록 메모 (편집기에만 표시)" placeholder="메모 (문서에 들어가지 않음)"
                        value={block.note ?? ""}
                        onInput={(e) => w.updateBlock(block.id, { note: e.currentTarget.value })} />
                    </>}>
                    <textarea class={css.textarea} aria-label="블록 본문" placeholder="내용을 입력하세요" spellcheck={false}
                      value={block.body}
                      onInput={(e) => w.updateBlock(block.id, { body: e.currentTarget.value })} />
                  </Shell>
                </Show>
              );
            }
            const items = () => result()?.slots[block.slot] ?? [];
            const def = () => {
              const n = w.node;
              if (!n) return undefined;
              const d = w.shippedBlock(n.id, block.id, n.kind, !!n.yaml);
              return d?.kind === "auto" ? d : undefined;
            };
            const lead = () => words().slotDescriptions[block.slot] ?? "";
            const title = () => headingText(block.heading || block.slot);
            const bundled = () => def()?.description ?? "";
            const [guideOpen, setGuideOpen] = createSignal(false);
            const [draft, setDraft] = createSignal("");
            let guideField: HTMLTextAreaElement | undefined;
            const shown = () => (block as AutoBlock).description || lead();
            function toggleGuide() {
              const open = !guideOpen();
              if (open) setDraft(() => shown());
              setGuideOpen(() => open);
              if (open) setTimeout(() => guideField?.focus());
            }
            function resetGuide() {
              w.updateBlock(block.id, { description: bundled() });
              setDraft(() => bundled() || lead());
            }
            return (
              <Show when={items().length > 0}>
                <Shell block={block} index={index()} label={title()}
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
                          <button type="button" class={css.tool} disabled={block.description === bundled()}
                            onClick={resetGuide}><RotateCcw /> 리셋</button>
                        </div>
                      </div>
                      <textarea ref={guideField} class={css.textarea} aria-label="안내 설명" spellcheck={false}
                        placeholder={lead()}
                        value={draft()}
                        onInput={(e) => {
                          setDraft(() => e.currentTarget.value);
                          w.updateBlock(block.id, { description: e.currentTarget.value });
                        }} />
                    </div>
                  </Show>
                  <div class={css.itemList}>
                  <For each={items()}>
                    {(item) => {
                      const label = instructionLabel(item.kind);
                      const text = item.text;
                      return (
                        <div class={css.blockItem}
                          onDblClick={() => { if (item.target) openDocument(item.target); }}>
                          <Show when={label}><span class={css.language}>{label}</span></Show>
                          {text}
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
  </>;
}

/** A docs node only hands its host a reference: a title, a line on when to read it, and its path in the project. */
function DocsReference() {
  return (
    <div class={css.paper}>
      <div class={css.stack}>
        <div class={css.pageInfo} role="group" aria-label="문서 참조">
          <div class={css.titleRow}>
            <input class={css.titleInput} aria-label="문서 제목" placeholder="문서 제목"
              value={w.node?.name ?? ""}
              onInput={(e) => w.rename(e.currentTarget.value)} />
            <span class={css.hint}>붙은 문서의 참조 목록에 주입되는 프로젝트 문서</span>
          </div>
          <input class={css.descriptionInput} aria-label="문서 설명" placeholder="상위 문서에 표시될 한 줄 설명"
            value={w.node?.description ?? ""}
            onInput={(e) => w.patch({ description: e.currentTarget.value })} />
          <input class={css.descriptionInput} aria-label="문서 경로" placeholder="프로젝트 루트 기준 경로 (예: docs/architecture.md)"
            spellcheck={false}
            value={w.node?.path ?? ""}
            onInput={(e) => w.patch({ path: e.currentTarget.value })} />
        </div>
      </div>
    </div>
  );
}

export function Document() {
  return <Show when={w.node?.id} keyed fallback={<p>그래프에 노드를 추가하세요.</p>}>
    {(_id) => <Show when={w.node?.kind === "Model"} fallback={
      <Show when={w.node?.kind === "Docs"} fallback={<Editor />}><DocsReference /></Show>}><Catalog /></Show>}
  </Show>;
}
