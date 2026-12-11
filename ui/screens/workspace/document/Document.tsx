import { createMemo, For, Loading, Show, deep } from "solid-js";
import { bake, templates } from "../../../services/bake";
import { work as w } from "../state/workspaceStore";
import { bar, grow, muted } from "../Workspace.css";
import { Code } from "./Code";
import * as css from "./Document.css";

function Preview() {
  const request = createMemo(
    () => ({ project: deep(w.state.project), id: w.state.session.document }),
    { name: "Preview.request" },
  );
  const output = createMemo(() => bake(request().project, request().id), {
    name: "Preview.output",
  });
  return (
    <Loading on={request()} fallback={<div>변환 중…</div>}>
      <Show when={output()?.issues.length}>
        <div role="alert" class={css.issues}>
          <For each={output()?.issues ?? []}>
            {(issue) => (
              <div>
                {issue.code} · {issue.key} · {issue.line}행 {issue.column}열
              </div>
            )}
          </For>
        </div>
      </Show>
      <Code yaml={w.node?.yaml} text={output()?.text ?? ""} readOnly />
    </Loading>
  );
}

function Source() {
  const base = createMemo(templates, { name: "Source.base" });
  const text = createMemo(
    () => {
      const n = w.node;
      return n ? (n.body ?? base()?.[n.yaml ? "YamlEntry" : n.kind] ?? "") : "";
    },
    { name: "Source.text" },
  );
  return (
    <Code
      yaml={w.node?.yaml}
      text={text()}
      readOnly={false}
      onEdit={(body) => w.patch({ body })}
    />
  );
}

export function Document() {
  const preview = createMemo(() => w.state.session.mode === "preview", {
    name: "Document.preview",
  });
  return (
    <Show when={w.node} fallback={<div class={bar}>문서를 선택하세요.</div>}>
      <div class={bar}>
        <strong class={grow}>{w.node?.path}</strong>
        <span class={muted}>
          {w.node?.body === undefined ? "기본 템플릿" : "사용자 편집"}
        </span>
        <button
          disabled={w.node?.body === undefined || preview()}
          onClick={() => w.patch({ body: undefined })}
        >
          기본값 복원
        </button>
        <button
          aria-pressed={!preview() ? "true" : "false"}
          onClick={() => w.send({ type: "edit" })}
        >
          편집
        </button>
        <button
          aria-pressed={preview() ? "true" : "false"}
          onClick={() => w.send({ type: "preview" })}
        >
          베이크 결과
        </button>
      </div>
      <Loading
        on={w.state.session.document}
        fallback={<div>문서 준비 중…</div>}
      >
        <Show when={preview()} fallback={<Source />}>
          <Preview />
        </Show>
      </Loading>
    </Show>
  );
}
