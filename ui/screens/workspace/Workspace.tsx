import { Show } from "solid-js";
import { work } from "./state/workspaceStore";
import { Firewall } from "../../shared/components/Firewall";
import { FileBar } from "./FileBar";
import { Graph } from "./graph/Graph";
import { Inspector } from "./inspector/Inspector";
import { Document } from "./document/Document";
import * as css from "./Workspace.css";

export function Workspace() {
  return (
    <div class={css.layout}>
      <header class={css.header}>
        <Firewall label="프로젝트">
          <FileBar />
        </Firewall>
      </header>
      <Show when={work.state.generation + 1} keyed>
        {(_generation) => (
          <>
            <section class={css.graph}>
              <Firewall label="그래프">
                <Graph />
              </Firewall>
            </section>
            <aside class={css.side}>
              <Firewall label="속성">
                <Inspector />
              </Firewall>
            </aside>
            <section class={css.editor}>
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
