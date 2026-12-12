import { TitleBar, type Screen } from "./TitleBar";
import { Git } from "./git/Git";
import { StatusBar } from "./quota/StatusBar";
import { createDivider, Divider } from "./Divider";
import { Graph } from "./graph/Graph";
import { Scripts } from "./inspector/Scripts";
import { Inspector } from "./inspector/Inspector";
import { createSignal, onSettled, Show } from "solid-js";
import { ExportDialog } from "./exportDialog/ExportDialog";
import type { FileData } from "../../services/files";
import { importDocuments, watchDropZone } from "../../services/external";
import { work as w } from "./state/workspaceStore";
import { Firewall } from "../../shared/components/Firewall";
import { FileBar } from "./FileBar";
import { Document } from "./document/Document";
import * as css from "./Workspace.css";

import { Terminal } from "./terminal/Terminal";
import { ContextMenu } from "./contextMenu/ContextMenu";

function Board(props:{edit:(id:string)=>void}) {
  const split = createDivider(true);
  return <div class={css.board}>
    <section class={css.graph}><Firewall label="그래프"><Graph edit={props.edit}/></Firewall></section>
    <Divider control={split}/>
    <aside class={css.side} inert={!!split.edge()} aria-label="속성 패널">
      <div class={css.sideScroll}>
        <Firewall label="속성"><Inspector collapse={split.collapse}/></Firewall>
      </div>
    </aside>
  </div>;
}

export function Workspace() {
  const [snapshot, setSnapshot] = createSignal<FileData | null>(null);
  const [screen, setScreen] = createSignal<Screen>("session");
  const editing = () => screen() === "bake";
  const [notice, setNotice] = createSignal("");
  function failed() {
    setNotice(() => "UTF-8 문서를 확인하세요. 한 번에 최대 32개, 합계 2 MiB까지 가능합니다.");
  }
  function receive(files: [string,string][]) {
    if (w.state.opening || snapshot()) return;
    if (!files.length) return;
    w.importDocuments(files);
    setScreen(() => "bake");
    setNotice(() => files.length + "개 문서를 추가했습니다. 같은 이름은 번호로 구분합니다.");
  }
  let terminalBox!: HTMLDivElement;
  // Drops on the visible terminal type paths there (Terminal handles them); elsewhere they import documents.
  onSettled(() => watchDropZone({
    over() {},
    leave() {},
    async drop(paths, point) {
      if (!paths.some(path => /\.(md|ya?ml)$/i.test(path))) return;
      const hit = document.elementFromPoint(point.x, point.y);
      if (screen() === "session" && hit && terminalBox.contains(hit)) return;
      const generation = w.state.generation;
      try {
        const files = await importDocuments(paths);
        if (generation === w.state.generation) receive(files);
      } catch { failed(); }
    },
  }, failed));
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
  return <div class={css.layout} onDragOver={e => e.preventDefault()} onDrop={e => {
    e.preventDefault();
    if (e.dataTransfer) void importFiles(Array.from(e.dataTransfer.files));
  }}>
    <TitleBar screen={screen()} select={value => setScreen(() => value)} importFiles={importFiles}/>
    <div hidden={!editing()}>
      <Firewall label="프로젝트"><FileBar active={editing()} onExport={() => setSnapshot(() => w.capture())}/></Firewall>
    </div>
    <Show when={notice()}><button role="status" onClick={() => setNotice(() => "")}>{notice()}　×</button></Show>
    <Show when={snapshot()} keyed>{data =>
      <Firewall label="내보내기"><ExportDialog data={data} close={() => setSnapshot(() => null)}/></Firewall>}
    </Show>
    <div inert={w.state.opening} class={css.scroll}>
      <div ref={terminalBox} hidden={screen() !== "session"} style={{ height: "100%" }}>
        <Firewall label="터미널"><Terminal /></Firewall>
      </div>
      <div hidden={screen() !== "git"} style={{ height: "100%" }}>
        <Firewall label="Git"><Git active={screen() === "git"}/></Firewall>
      </div>
      <Show when={editing()}>
        <Show when={w.state.generation+1} keyed>{(_generation) =>
          <div ref={studio} class={css.studio}>
            <Board edit={editDocument}/>
            <Divider/>
            <section class={css.editor}><Firewall label="문서"><Show when={w.node?.kind === "Script"} fallback={<Document/>}><div class={css.scroll}><Scripts/></div></Show></Firewall></section>
          </div>}
        </Show>
      </Show>
    </div>
    <Firewall label="사용량"><StatusBar/></Firewall>
    <ContextMenu/>
  </div>;
}
