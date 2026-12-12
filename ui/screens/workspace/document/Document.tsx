import { createEffect, createSignal, onSettled, Show } from "solid-js";
import { bake, templates } from "../../../services/bake";
import { native } from "../../../services/external";
import { work as w } from "../state/workspaceStore";
import { parts, templateBlocks } from "../state/blocks";
import * as css from "../Workspace.css";
import { Catalog } from "./Catalog";

const names: Record<string,string> = {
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

function Editor() {
  const id = w.state.session.document;
  const preview = () => w.state.session.mode === "preview";
  const [output,setOutput] = createSignal("");
  const [error, setError] = createSignal("");
  let paper!: HTMLDivElement;
  let ready = false, revision = 0, composing = false;
  let rendered = "";
  function commit() {
    if (preview() || !ready || w.node?.id !== id || composing) return;
    const text = serialize(paper);
    if (text === rendered) return;
    rendered = text;
    w.patch({body:text});
  }
  function paint(source: string, values: string[]) {
    const fragment = document.createDocumentFragment();
    const paths = w.state.project.nodes.map(n => n.path);
    let binding = 0;
    for (const block of templateBlocks(source)) {
      if (block.key !== undefined) {
        const span = document.createElement("span");
        span.contentEditable = "false";
        span.dataset.source = block.source;
        span.className = css.binding;
        span.title = names[block.key] ?? "연결된 값";
        const value = values[binding++];
        span.textContent = value ?? span.title;
        span.hidden = value === "";
        fragment.append(span);
        continue;
      }
      for (const part of parts(block.source, paths)) {
        if (!part.label && !part.options) {
          fragment.append(part.value);
          continue;
        }
        const chip = document.createElement("span");
        chip.contentEditable = "false";
        chip.dataset.source = part.value;
        if (part.options) {
          const select = document.createElement("select");
          select.setAttribute("aria-label", part.label ?? part.value);
          for (const value of part.options) {
            const label = value.startsWith("<") ? "자동 · " + parts(value,[])[0]?.label : value;
            select.add(new Option(label, value, false, value === part.value));
          }
          select.onchange = () => {
            chip.dataset.source = select.value;
            commit();
          };
          chip.append(select);
        } else {
          chip.className = css.chip;
          chip.textContent = part.label ?? "";
        }
        fragment.append(chip);
      }
    }
    paper.replaceChildren(fragment);
    rendered = source;
    ready = true;
  }
  async function refresh() {
    const ticket = ++revision;
    const project = w.capture().project;
    const node = project.nodes.find(n => n.id === id);
    if (!node) return;
    try {
      const source = node.body ?? (native ? (await templates())[node.yaml ? "YamlEntry" : node.kind] : "");
      const result = native ? await bake(project,id) : undefined;
      if (ticket !== revision || w.node?.id !== id || !paper.isConnected) return;
      setOutput(() => result?.text ?? "");
      if (ready && (paper.contains(document.activeElement) || composing)) return;
      paint(source,result?.bindings ?? []);
      setError(() => result?.issues.length ? "연결 또는 문서 값을 확인하세요" : "");
    } catch {
      if (ticket === revision) setError(() => "문서를 불러올 수 없습니다.");
    }
  }
  createEffect(() => [w.state.revision, preview()], () => {
    if (ready && paper.contains(document.activeElement)) return;
    const timer = setTimeout(() => void refresh(), 60);
    return () => clearTimeout(timer);
  });
  onSettled(() => { void refresh(); return () => { revision++; }; });
  return <>
    <div class={css.bar}>
      <strong class={css.grow}>{w.node?.path}</strong>
      <Show when={error()}><span role="alert">{error()}</span></Show>
      <button aria-pressed={!preview()?"true":"false"} onClick={() => w.send({type:"edit"})}>칩 편집</button>
      <button disabled={!native} title={native ? "실제 문서 문자열" : "데스크톱 앱에서 사용 가능"}
        aria-pressed={preview()?"true":"false"} onClick={() => {commit(); w.send({type:"preview"}); void refresh();}}>실제 출력</button>
    </div>
    <Show when={preview()}><div class={css.paper} aria-label="실제 출력">{output()}</div></Show>
    <div hidden={preview()} ref={paper} class={css.paper} role="textbox" aria-label="문서 편집" aria-multiline="true"
      contenteditable="true" spellcheck={false}
      onCompositionStart={() => { composing = true; }}
      onCompositionEnd={() => { composing = false; commit(); }}
      onInput={commit}
      onFocusOut={() => { commit(); void refresh(); }}
      onPaste={e => {
        e.preventDefault();
        document.execCommand("insertText",false,e.clipboardData?.getData("text/plain") ?? "");
      }}
      onBeforeInput={e => {
        if (e.inputType === "insertParagraph" || e.inputType === "insertLineBreak") {
          e.preventDefault();
          document.execCommand("insertText",false,"\n");
        }
      }}
    />
  </>;
}

export function Document() {
  return <Show when={w.node?.id} keyed fallback={<p>그래프에 노드를 추가하세요.</p>}>
    {(_id) => <Show when={w.node?.kind === "Model"} fallback={<Editor/>}><Catalog/></Show>}
  </Show>;
}
