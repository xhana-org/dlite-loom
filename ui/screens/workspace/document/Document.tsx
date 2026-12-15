import { createEffect, createMemo, createSignal, For, onSettled, Show } from "solid-js";
import { bake, type AutoSlot, type Block, type Result } from "../../../services/bake";
import { work as w } from "../state/workspaceStore";
import { bundledBlockDefault, defaultBlocksFor } from "../state/routingSample";
import { formatLabel, property } from "../state/blocks";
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

function Editor() {
  const id = w.state.session.document;
  const preview = () => w.state.session.mode === "preview";
  const [result, setResult] = createSignal<Result | undefined>();
  const [error, setError] = createSignal("");
  const [copied, setCopied] = createSignal(false);
  const [importOpen, setImportOpen] = createSignal(false);
  const [importText, setImportText] = createSignal("");
  const [importError, setImportError] = createSignal("");
  let fileInput: HTMLInputElement | undefined;
  let revision = 0;

  const blocks = createMemo<Block[]>(() => {
    const n = w.node;
    if (!n) return [];
    return n.blocks?.length ? n.blocks : defaultBlocksFor(n.kind, !!n.yaml);
  });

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
          <div class={css.cardHead}>
            <span class={css.badge}>AI 응답 JSON 붙여넣기 또는 파일 열기</span>
            <div class={css.actions}>
              <input ref={fileInput} type="file" accept=".json,application/json" hidden
                onChange={(e) => void loadJsonFile(e.currentTarget.files?.[0])} />
              <button type="button" onClick={() => fileInput?.click()}>파일 선택</button>
              <button type="button" onClick={applyImport}>적용</button>
              <button type="button" onClick={() => setImportOpen(() => false)}>취소</button>
            </div>
          </div>
          <textarea class={css.textarea} rows={6} spellcheck={false}
            placeholder='{"name": "...", "description": "...", "blocks": [...]}'
            value={importText()}
            onInput={(e) => setImportText(() => e.currentTarget.value)} />
          <Show when={importError()}>
            <span role="alert" class={css.errorText}>{importError()}</span>
          </Show>
        </div>
      </Show>

      <div class={css.stack}>
        <div class={css.card} role="group" aria-label="문서 정보">
          <span class={css.badge}>문서 정보 · 상위 문서에 주입되는 제목과 설명</span>
          <input class={css.titleInput} aria-label="문서 제목" placeholder="문서 제목"
            value={w.node?.name ?? ""}
            onInput={(e) => w.rename(e.currentTarget.value)} />
          <input class={css.field} aria-label="문서 설명" placeholder="상위 문서에 표시될 한 줄 설명"
            value={w.node?.description ?? ""}
            onInput={(e) => w.patch({ description: e.currentTarget.value })} />
        </div>

        <For each={blocks()}>
          {(block, index) => {
            const total = () => blocks().length;
            if (block.kind === "text") {
              return (
                <div class={css.card} role="group" aria-label={block.heading || "본문 블록"}>
                  <div class={css.cardHead}>
                    <input class={css.headingInput} aria-label="블록 제목" placeholder="블록 제목 (선택)"
                      value={block.heading}
                      onInput={(e) => w.updateBlock(block.id, { heading: e.currentTarget.value })} />
                    <div class={css.actions}>
                      <button type="button" aria-label="위로 이동" disabled={index() === 0}
                        onClick={() => w.moveBlock(index(), index() - 1)}>↑</button>
                      <button type="button" aria-label="아래로 이동" disabled={index() === total() - 1}
                        onClick={() => w.moveBlock(index(), index() + 1)}>↓</button>
                      <button type="button" onClick={() => w.removeBlock(block.id)}>삭제</button>
                    </div>
                  </div>
                  <textarea class={css.textarea} aria-label="블록 본문" placeholder="내용 입력" spellcheck={false}
                    value={block.body}
                    onInput={(e) => w.updateBlock(block.id, { body: e.currentTarget.value })} />
                </div>
              );
            }
            const items = () => result()?.slots[block.slot] ?? [];
            const def = () => {
              const n = w.node;
              if (!n) return undefined;
              const d = bundledBlockDefault(n.id, block.id, n.kind, !!n.yaml);
              return d?.kind === "auto" ? d : undefined;
            };
            return (
              <div class={css.card} role="group" aria-label={slotLabels[block.slot]}>
                <div class={css.cardHead}>
                  <span class={css.badge}>{slotLabels[block.slot]} · 자동 주입 됨</span>
                  <div class={css.actions}>
                    <button type="button" aria-label="위로 이동" disabled={index() === 0}
                      onClick={() => w.moveBlock(index(), index() - 1)}>↑</button>
                    <button type="button" aria-label="아래로 이동" disabled={index() === total() - 1}
                      onClick={() => w.moveBlock(index(), index() + 1)}>↓</button>
                    <button type="button" onClick={() => {
                      const d = def();
                      if (d) w.updateBlock(block.id, { heading: d.heading, description: d.description });
                    }}>리셋</button>
                  </div>
                </div>
                <input class={css.headingInput} aria-label="자동 블록 제목" placeholder="블록 제목"
                  value={block.heading}
                  onInput={(e) => w.updateBlock(block.id, { heading: e.currentTarget.value })} />
                <textarea class={css.textarea} aria-label="자동 블록 설명" placeholder="자동 주입 항목 앞에 들어갈 안내 설명 (선택)"
                  rows={1} spellcheck={false}
                  value={block.description}
                  onInput={(e) => w.updateBlock(block.id, { description: e.currentTarget.value })} />
                <Show when={items().length > 0} fallback={<span class={css.emptyHint}>연결된 항목 없음 (내보내기 시 자동 생략)</span>}>
                  <For each={items()}>
                    {(item) => {
                      const label = item.kind === "ReportDirectory" ? "보고서 경로" : property(item.kind ?? null)?.label;
                      const owner = item.delivery && item.target
                        ? w.state.project.nodes.find((n) => n.id === item.target)?.name
                        : undefined;
                      const text = item.delivery
                        ? [owner, formatLabel(item.delivery)].filter(Boolean).join(" · ")
                        : item.text;
                      return (
                        <div class={css.blockItem}
                          onDblClick={() => { if (item.target) openDocument(item.target); }}>
                          <Show when={label}><strong class={css.language}>{label}</strong></Show>
                          {text}
                        </div>
                      );
                    }}
                  </For>
                </Show>
              </div>
            );
          }}
        </For>
      </div>
    </div>
  </>;
}

export function Document() {
  return <Show when={w.node?.id} keyed fallback={<p>그래프에 노드를 추가하세요.</p>}>
    {(_id) => <Show when={w.node?.kind === "Model"} fallback={<Editor />}><Catalog /></Show>}
  </Show>;
}
