import { ExportDialog } from "./exportDialog/ExportDialog";
import type { FileData } from "../../services/files";
import { createSignal, Show } from "solid-js";
import { work } from "./state/workspaceStore";
import { Firewall } from "../../shared/components/Firewall";
import { FileBar } from "./FileBar";
import { Graph } from "./graph/Graph";
import { Inspector } from "./inspector/Inspector";
import { Document } from "./document/Document";
import * as css from "./Workspace.css";

export function Workspace() {
  const [snapshot, setSnapshot] = createSignal<FileData | null>(null);
  return (
    <div class={css.layout}>
      <header class={css.header}>
        <Firewall label="프로젝트">
          <FileBar onExport={() => setSnapshot(() => work.capture())} />
        </Firewall>
      </header>
      <Show when={snapshot()} keyed>
        {(data) => (
          <Firewall label="내보내기">
            <ExportDialog data={data} close={() => setSnapshot(() => null)} />
          </Firewall>
        )}
      </Show>
      <Show when={work.state.generation + 1} keyed>
        {(_generation) => (
          <>
            <section inert={work.state.opening} class={css.graph}>
              <Firewall label="그래프">
                <Graph />
              </Firewall>
            </section>
            <aside inert={work.state.opening} class={css.side}>
              <Firewall label="속성">
                <Inspector />
              </Firewall>
            </aside>
            <section inert={work.state.opening} class={css.editor}>
              <Firewall label="문서">
                <Document />
              </Firewall>
            </section>
          </>
        )}
      </Show>
    </div>
  );
}
