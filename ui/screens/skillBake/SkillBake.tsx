import { Show } from "solid-js";
import { can } from "../../services/host";
import { Firewall } from "../../shared/components/Firewall";
import { createDivider, Divider } from "./Divider";
import { Document } from "./document/Document";
import { ExportDialog } from "./exportDialog/ExportDialog";
import { FileBar } from "./FileBar";
import { Graph } from "./graph/Graph";
import { Inspector } from "./inspector/Inspector";
import { Scripts } from "./inspector/Scripts";
import { fileSession } from "./state/fileSession";
import { work as w } from "./state/workspaceStore";
import * as css from "./SkillBake.css";

function Board(props: { edit: (id: string) => void }) {
  const split = createDivider(true);
  return <div class={css.board}>
    <section class={css.graph} data-raw-controls=""><Firewall label="그래프"><Graph edit={props.edit} /></Firewall></section>
    <Divider control={split} />
    <aside class={css.side} inert={!!split.edge()} aria-label="속성 패널">
      <div class={css.sideScroll}>
        <Firewall label="속성"><Inspector collapse={split.collapse} /></Firewall>
      </div>
    </aside>
  </div>;
}

export function SkillBake() {
  let studio!: HTMLDivElement;
  function editDocument(id: string) {
    w.send({ type: "select", id });
    w.send({ type: "edit" });
    requestAnimationFrame(() => {
      const paper = studio.querySelector<HTMLElement>('[role="textbox"]');
      paper?.scrollIntoView({ block: "nearest" });
      paper?.focus({ preventScroll: true });
    });
  }
  return <div class={css.screen} inert={w.state.opening}>
    <Firewall label="프로젝트"><FileBar onExport={() => fileSession.openExport()} /></Firewall>
    <Show when={fileSession.exportData()} keyed>{data =>
      <Firewall label="내보내기"><ExportDialog data={data} close={() => fileSession.closeExport()} /></Firewall>}
    </Show>
    <Show when={w.state.generation + 1} keyed>{(_generation) =>
      <div ref={studio} class={css.studio} inert={!can("manage")}>
        <Board edit={editDocument} />
        <Divider />
        <section class={css.editor}>
          <Firewall label="문서">
            <Show when={w.node?.kind === "Script"} fallback={<Document />}>
              <div class={css.scroll}><Scripts /></div>
            </Show>
          </Firewall>
        </section>
      </div>}
    </Show>
  </div>;
}
