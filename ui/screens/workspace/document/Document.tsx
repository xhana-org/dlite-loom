import { createEffect, createSignal, onSettled, Show } from "solid-js";
import { bake, templates, type Result, type SourceBlock } from "../../../services/bake";
import { native } from "../../../services/external";
import { work as w } from "../state/workspaceStore";
import { formatLabel, parts, property } from "../state/blocks";
import * as css from "../Workspace.css";
import * as local from "./Document.css";
import { mountPrompt, type Prompt } from "./Prompt";
import { attachGrip } from "./reorder";
import { Catalog } from "./Catalog";

const names: Record<string,string> = {
  reportDirectory:"보고서 경로", reportExtension:"보고서 확장자", reportFile:"파일 보고",
  name:"이름", model:"모델", description:"설명", references:"참조 문서", links:"통신", stack:"기능 스택", models:"모델 규칙",
  "yaml.roles":"역할 목록", "yaml.name":"이름", "yaml.documents":"참조 문서",
  "yaml.communication":"통신", "yaml.instructions":"기능 스택",
};

function serialize(root: Node): string {
  if (root instanceof HTMLElement && root.dataset.source !== undefined) return root.dataset.source;
  if (root.nodeType === Node.TEXT_NODE) return root.textContent ?? "";
  if (root instanceof HTMLBRElement) return "\n";
  return Array.from(root.childNodes, (child,i) =>
    (i && child instanceof HTMLDivElement ? "\n" : "") + serialize(child)).join("");
}

// The source as the backend cut it; without a bake the whole source is plain text.
function sourceBlocks(source: string, result?: Result) {
  const blocks: SourceBlock[] = result?.blocks.length ? result.blocks : [{start:0, end:source.length}];
  return blocks.map(({start, end, key, prompt: p}) => ({
    key,
    source: source.slice(start, end),
    prompt: p && ({before:source.slice(start,p.start), text:source.slice(p.start,p.end),
      after:source.slice(p.end,end), yaml:p.yaml} satisfies Prompt),
  }));
}

function focusWriting(e:FocusEvent & {currentTarget:HTMLDivElement}) {
  const field = e.currentTarget;
  if (e.target === field && field.matches(":focus-visible"))
    field.contentEditable = field.classList.contains(css.body) ? "true" : "plaintext-only";
}

function beginWriting(e:MouseEvent & {currentTarget:HTMLDivElement}) {
  const selection = window.getSelection();
  if (!selection?.isCollapsed || (e.target as Element).closest("[data-source]")) return;
  const field = e.currentTarget;
  if (field.isContentEditable) return;
  const caret = selection.anchorNode, offset = selection.anchorOffset;
  field.contentEditable = field.classList.contains(css.body) ? "true" : "plaintext-only";
  field.focus({preventScroll:true});
  if (caret && field.contains(caret)) selection.collapse(caret,offset);
}

function Editor() {
  const id = w.state.session.document;
  const preview = () => w.state.session.mode === "preview";
  const [output,setOutput] = createSignal("");
  const [error, setError] = createSignal("");
  let paper!: HTMLDivElement;
  let ready = false, revision = 0, composing = false;
  let rendered = "";
  let paintedRevision = -1;
  function commit() {
    if (preview() || !ready || w.node?.id !== id || composing || paper.dataset.dragging) return;
    const text = serialize(paper);
    if (text === rendered) return;
    rendered = text;
    paintedRevision = -1;
    w.patch({body:text});
  }
  function openDocument(target:string) {
    if (!w.state.project.nodes.some(n => n.id === target)) return;
    commit();
    window.getSelection()?.removeAllRanges();
    w.send({type:"select",id:target});
    w.send({type:"edit"});
  }
  function addParagraph() {
    if (!ready || preview()) return;
    const line = document.createElement("span");
    line.className = css.paragraph;
    line.append(document.createTextNode("\n\n"));
    const anchor = paper.querySelector(":scope > [data-label]");
    if (anchor ? anchor.previousSibling : paper.lastChild) {
      paper.insertBefore(document.createTextNode("\n\n"),anchor);
    }
    paper.insertBefore(line,anchor);
    attachGrip(line,reordered);
    paper.contentEditable = "true";
    paper.focus();
    window.getSelection()?.collapse(line.lastChild,0);
    commit();
  }
  function reordered() {
    const chunks = Array.from(paper.childNodes, serialize);
    let text = "";
    for (const chunk of chunks) {
      if (text && chunk && !text.endsWith("\n") && !/^\r?\n/.test(chunk)) text += "\n\n";
      text += chunk;
    }
    if (text === rendered) return;
    paper.contentEditable = "false";
    rendered = text;
    paintedRevision = -1;
    w.patch({body:text});
  }
  function paint(source: string, result?: Result) {
    const fragment = document.createDocumentFragment();
    const destinations = new Map(w.state.project.nodes.filter(n => n.path).map(n => [n.path,n.id] as const));
    const paths = [...destinations.keys()];
    let paragraph: HTMLSpanElement | undefined;
    function appendInline(child: string | Node) {
      if (!paragraph) {
        paragraph = document.createElement("span");
        paragraph.className = css.paragraph;
        fragment.append(paragraph);
      }
      paragraph.append(child);
    }
    let binding = 0;
    const occurrences = new Map<string,number>();
    for (const block of sourceBlocks(source, result)) {
      if (block.key !== undefined) {
        const span = document.createElement("span");
        span.contentEditable = "false";
        span.dataset.source = block.source;
        span.className = css.binding;
        span.title = names[block.key] ?? "연결된 값";
        const index = binding++;
        const value = result?.bindings[index];
        const prompt = block.prompt;
        if (prompt) {
          span.className = css.block;
          span.dataset.label = span.title + " - 자동 주입 됨";
          const ordinal = occurrences.get(block.key) ?? 0;
          occurrences.set(block.key,ordinal+1);
          const key = block.key+"-"+ordinal;
          const original = w.node?.promptDefaults?.[key] ?? prompt.text;
          mountPrompt(span,prompt,original,(next,reset) => {
            if (id !== w.node?.id || span.dataset.source === next) return;
            span.dataset.source = next;
            rendered = serialize(paper);
            paintedRevision = -1;
            w.savePrompt(key,original,rendered,reset);
          });
        }
        const rows = result?.rows[index] ?? [];
        if (rows.length && result) {
          for (const {start,end,target,kind,delivery} of rows) {
            const item = document.createElement("span");
            item.className = css.blockItem;
            const label = kind === "ReportDirectory" ? "보고서 경로" : property(kind)?.label;
            if (label) {
              const heading = document.createElement("strong");
              heading.className = local.language;
              heading.textContent = label;
              item.append(heading);
            }
            const text = result.text.slice(start,end).trim();
            const owner = delivery && target ? w.state.project.nodes.find(n => n.id === target)?.name : undefined;
            item.append(delivery ? [owner,formatLabel(delivery)].filter(Boolean).join(" · ") : text);
            if (target) {
              item.dataset.target = target;
              item.ondblclick = e => { e.stopPropagation(); openDocument(target); };
            }
            span.append(item);
          }
          if (rows.length === 1 && rows[0]?.target) {
            const target = rows[0].target;
            span.ondblclick = () => openDocument(target);
          }
        } else if (prompt) {
          if (value && !value.includes(prompt.text)) span.append(value);
        } else span.textContent = value ?? span.title;
        span.hidden = value === "";
        if (span.dataset.label !== undefined) {
          paragraph = undefined;
          fragment.append(span);
        } else appendInline(span);
        continue;
      }
      for (const part of parts(block.source, paths)) {
        if (!part.label && !part.options) {
          for (const piece of part.value.split(/((?:\r?\n){2,})/)) {
            if (!piece) continue;
            appendInline(piece);
            if (/^(?:\r?\n){2,}$/.test(piece)) paragraph = undefined;
          }
          continue;
        }
        const chip = document.createElement("span");
        chip.contentEditable = "false";
        chip.dataset.source = part.value;
        chip.className = css.chip;
        chip.textContent = part.label ?? part.value;
        const path = destinations.get(part.value);
        if (path) chip.ondblclick = () => openDocument(path);
        else if (part.options) {
          const options = part.options;
          chip.onclick = () => {
            if (!window.getSelection()?.isCollapsed || chip.firstElementChild) return;
            const select = document.createElement("select");
            select.setAttribute("aria-label",part.value);
            for (const option of options) select.add(new Option(option,option,false,option === chip.dataset.source));
            select.onchange = () => {
              chip.dataset.source = select.value;
              commit();
              select.blur();
            };
            select.onblur = () => { chip.textContent = chip.dataset.source ?? ""; };
            chip.replaceChildren(select);
            select.focus();
            try { select.showPicker?.(); } catch { select.focus(); }
          };
        }
        appendInline(chip);
      }
    }
    for (const child of Array.from(fragment.children)) {
      if (child instanceof HTMLElement && !child.hidden && (child.dataset.label || child.textContent?.trim()))
        attachGrip(child,reordered);
    }
    paper.replaceChildren(fragment);
    rendered = source;
    ready = true;
  }
  async function refresh() {
    const ticket = ++revision;
    const snapshotRevision = w.state.revision;
    const project = w.capture().project;
    const node = project.nodes.find(n => n.id === id);
    if (!node) return;
    try {
      const source = node.body ?? (native ? (await templates())[node.yaml ? "YamlEntry" : node.kind] : "");
      const result = native ? await bake(project,id) : undefined;
      if (ticket !== revision || w.node?.id !== id || !paper.isConnected) return;
      setOutput(() => result?.text ?? "");
      const selection = window.getSelection();
      if (ready && (paper.dataset.dragging || paper.contains(document.activeElement) || composing ||
          (selection && !selection.isCollapsed && selection.containsNode(paper,true)))) return;
      if (!ready || snapshotRevision !== paintedRevision || source !== rendered || paintedRevision < 0) {
        paint(source,result);
        paintedRevision = snapshotRevision;
      }
      setError(() => result?.issues.length ? "연결 또는 문서 값을 확인하세요" : "");
    } catch {
      if (ticket === revision) setError(() => "문서를 불러올 수 없습니다.");
    }
  }
  // The body is tracked too: the bundled preset receives its generated sections after it opens.
  createEffect(() => [w.state.revision, preview(), w.node?.body], () => {
    if (ready && paper.contains(document.activeElement)) return;
    const timer = setTimeout(() => void refresh(), 60);
    return () => clearTimeout(timer);
  });
  onSettled(() => { void refresh(); return () => { revision++; }; });
  return <>
    <div class={css.bar}>
      <strong class={css.grow}>{w.node?.path}</strong>
      <Show when={error()}><span role="alert">{error()}</span></Show>
      <Show when={!preview()}><button onClick={addParagraph}>＋ 본문 블록</button></Show>
      <div role="group" aria-label="문서 보기" class={local.toggle} data-preview={preview() ? "true" : "false"}>
        <button aria-pressed={preview() ? "false" : "true"} onClick={() => w.send({type:"edit"})}>블록뷰</button>
        <button disabled={!native} aria-pressed={preview() ? "true" : "false"}
          onClick={() => { commit(); w.send({type:"preview"}); void refresh(); }}>미리보기</button>
      </div>
    </div>
    <Show when={preview()}><div class={css.paper} aria-label="미리보기">{output()}</div></Show>
    <div hidden={preview()} class={css.paper}
      onPointerDown={e => {
        const active = document.activeElement;
        if (active instanceof HTMLElement && active.isContentEditable && e.currentTarget.contains(active)
            && !composing && e.button === 0 && !e.shiftKey) active.blur();
      }}
      onCopy={e => {
        const selection = window.getSelection();
        if (!e.clipboardData || !selection || selection.isCollapsed || !selection.rangeCount) return;
        const range = selection.getRangeAt(0);
        if (!e.currentTarget.contains(range.commonAncestorContainer)) return;
        const text = selection.toString();
        if (!text) return;
        e.preventDefault();
        e.clipboardData.setData("text/plain",text);
      }}>
      <Show when={w.node?.kind !== "Entry"}>
        <div class={[css.block,css.metadata]} role="group" aria-label="문서 제목과 설명" data-label="문서 정보">
          <div class={local.title} aria-label="문서 제목" role="textbox" tabindex={0}
            onClick={beginWriting} onFocusIn={focusWriting}
            onBeforeInput={e => { if (e.inputType === "insertParagraph") e.preventDefault(); }}
            onBlur={e => {
              const field = e.currentTarget;
              field.contentEditable = "false";
              w.rename(field.innerText.trim());
            }}>{w.node?.name}</div>
          <div class={local.description} aria-label="문서 설명" role="textbox" tabindex={0}
            onClick={beginWriting} onFocusIn={focusWriting}
            onBlur={e => {
              const field = e.currentTarget;
              field.contentEditable = "false";
              w.patch({description:field.innerText});
            }}>{w.node?.description ?? ""}</div>
        </div>
      </Show>
      <div ref={paper} class={css.body} role="textbox" aria-label="문서 편집" aria-multiline="true"
      tabindex={0} spellcheck={false} onClick={beginWriting} onFocusIn={focusWriting}
      onCompositionStart={() => { composing = true; }}
      onCompositionEnd={() => { composing = false; commit(); }}
      onInput={e => { if (e.target === paper) commit(); }}
      onFocusOut={e => { if (e.target === paper) { commit(); paper.contentEditable = "false"; } if (!paper.contains(e.relatedTarget as Node | null)) void refresh(); }}
      onPaste={e => {
        if (e.target !== paper) return;
        e.preventDefault();
        document.execCommand("insertText",false,e.clipboardData?.getData("text/plain") ?? "");
      }}
      onBeforeInput={e => {
        if (e.target !== paper) return;
        if (e.inputType === "insertParagraph" || e.inputType === "insertLineBreak") {
          e.preventDefault();
          document.execCommand("insertText",false,"\n");
        }
      }}
      />
    </div>
  </>;
}

export function Document() {
  return <Show when={w.node?.id} keyed fallback={<p>그래프에 노드를 추가하세요.</p>}>
    {(_id) => <Show when={w.node?.kind === "Model"} fallback={<Editor/>}><Catalog/></Show>}
  </Show>;
}
