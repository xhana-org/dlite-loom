import { Graph } from "./graph/Graph";
import { Inspector } from "./inspector/Inspector";
import { createMemo, createSignal, For, onSettled, Show } from "solid-js";
import { ExportDialog } from "./exportDialog/ExportDialog";
import type { FileData } from "../../services/files";
import { watchDocuments } from "../../services/external";
import { work as w } from "./state/workspaceStore";
import { Firewall } from "../../shared/components/Firewall";
import { FileBar } from "./FileBar";
import { Document } from "./document/Document";
import * as css from "./Workspace.css";

const stages = [
  ["entry", "시작 규칙", "역할을 확인하고 필요한 문서를 불러옵니다."],
  ["lead", "Orchestrator", "작업을 나누고 담당 에이전트를 정합니다."],
  ["delegate", "작업 위임", "목적과 범위, 제약 조건, 완료 조건을 전달합니다."],
  ["worker", "Worker", "할당받은 범위에서 작업을 수행합니다."],
  ["ask", "질문", "추가 결정이 필요하면 오케스트레이터에게 묻습니다."],
  ["manage", "응답 및 관리", "질문에 답하고 작업 상태를 확인합니다."],
  ["report", "결과 보고", "변경 사항과 검증 결과를 전달합니다."],
] as const;

function Home(props: { open: (id: string) => void }) {
  const [step, select] = createSignal(1);
  const current = () => stages[step()]!;
  const node = () => w.state.project.nodes.find(n => n.id === current()[0]);
  return <section class={css.home}>
    <div class={css.eyebrow}>ADE　 /　 WORKSPACE</div>
    <h1>오케스트레이션</h1>
    <p class={css.sub}>작업 흐름에서 단계를 선택해 역할과 연결된 문서를 확인하세요.</p>
    <div class={css.columns}>
      <div class={css.rail}>
        <For each={stages} keyed={false}>{(item, i) =>
          <button aria-pressed={step() === i ? "true" : "false"} onClick={() => select(() => i)}>
            <span class={css.number}>0{i+1}</span> {item()[1]}
          </button>}
        </For>
      </div>
      <article class={css.detail}>
        <div class={css.eyebrow}>PIPELINE　 /　 0{step()+1}</div>
        <h2>{current()[1]}</h2>
        <p>{current()[2]}</p>
        <Show when={node()} fallback={<p>현재 프로젝트에 이 단계의 문서가 없습니다.</p>}>
          <button class={css.file} onClick={() => props.open(current()[0])}>{node()?.path}　↗</button>
          <For each={w.state.project.edges.filter(e => e.reference && e.from === current()[0])}>
            {edge => <button class={css.file} onClick={() => props.open(edge.to)}>
              {w.state.project.nodes.find(n => n.id === edge.to)?.path}　↗
            </button>}
          </For>
        </Show>
      </article>
    </div>
  </section>;
}

export function Workspace() {
  // Properties slide in only for exactly one selected node or a selected connection.
  const inspecting = createMemo(() => !!w.state.session.edge || w.state.session.selected.length === 1,
    { name: "Workspace.inspecting" });
  const [snapshot, setSnapshot] = createSignal<FileData | null>(null);
  const [editing, setEditing] = createSignal(false);
  const [notice, setNotice] = createSignal("");
  function open(id: string) {
    w.send({type:"select",id});
    setEditing(() => true);
  }
  function failed() {
    setNotice(() => "UTF-8 문서를 확인하세요. 한 번에 최대 32개, 합계 2 MiB까지 가능합니다.");
  }
  function receive(files: [string,string][]) {
    if (w.state.opening || snapshot()) return;
    if (!files.length) return;
    w.importDocuments(files);
    setEditing(() => true);
    setNotice(() => files.length + "개 문서를 추가했습니다. 같은 이름은 번호로 구분합니다.");
  }
  onSettled(() => watchDocuments(receive, failed));
  async function importFiles(files: File[]) {
    const docs = files.filter(f => /\.(md|ya?ml)$/i.test(f.name));
    if (files.length > 32 || docs.reduce((sum,f) => sum + f.size,0) > 2097152) return failed();
    const generation = w.state.generation;
    try {
      const data = await Promise.all(docs.map(async (f): Promise<[string,string]> =>
        [f.name, new TextDecoder("utf-8",{fatal:true,ignoreBOM:true}).decode(await f.arrayBuffer())]));
      if (generation === w.state.generation) receive(data);
    } catch { failed(); }
  }
  let studio!: HTMLDivElement;
  function editDocument(id: string) {
    w.send({type:"select",id});
    w.send({type:"edit"});
    requestAnimationFrame(() => {
      const paper = studio.querySelector<HTMLElement>('[role="textbox"]');
      paper?.scrollIntoView({block:"nearest"});
      paper?.focus({preventScroll:true});
    });
  }
  let picker!: HTMLInputElement;
  return <div class={css.layout} onDragOver={e => e.preventDefault()} onDrop={e => {
    e.preventDefault();
    if (e.dataTransfer) void importFiles(Array.from(e.dataTransfer.files));
  }}>
    <nav class={css.nav}>
      <strong>◈　Loom</strong>
      <button aria-pressed={!editing() ? "true" : "false"} onClick={() => setEditing(() => false)}>ADE 홈</button>
      <button aria-pressed={editing() ? "true" : "false"} onClick={() => setEditing(() => true)}>스킬 베이크</button>
      <input hidden ref={picker} type="file" multiple accept=".md,.yaml,.yml" onChange={e => {
        void importFiles(Array.from(e.currentTarget.files ?? []));
        e.currentTarget.value = "";
      }}/>
      <button onClick={() => picker.click()}>＋ 문서 가져오기</button>
    </nav>
    <div hidden={!editing()}>
      <Firewall label="프로젝트"><FileBar onExport={() => setSnapshot(() => w.capture())}/></Firewall>
    </div>
    <Show when={notice()}><button role="status" onClick={() => setNotice(() => "")}>{notice()}　×</button></Show>
    <Show when={snapshot()} keyed>{data =>
      <Firewall label="내보내기"><ExportDialog data={data} close={() => setSnapshot(() => null)}/></Firewall>}
    </Show>
    <div inert={w.state.opening} class={css.scroll}>
      <Show when={editing()} fallback={<Home open={open}/>}>
        <Show when={w.state.generation+1} keyed>{(_generation) =>
          <div ref={studio} class={css.studio}>
            <div class={css.board}>
              <section class={css.graph}><Firewall label="그래프"><Graph edit={editDocument}/></Firewall></section>
              <aside class={css.side} data-open={inspecting() ? "true" : "false"} inert={!inspecting()}>
                <Firewall label="속성"><Inspector/></Firewall>
              </aside>
            </div>
            <section class={css.editor}><Firewall label="문서"><Document/></Firewall></section>
          </div>}
        </Show>
      </Show>
    </div>
  </div>;
}
