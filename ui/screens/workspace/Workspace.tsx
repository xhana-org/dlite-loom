import { Firewall } from "../../shared/components/Firewall";
import { Graph } from "./graph/Graph";
import { Inspector } from "./inspector/Inspector";
import { Document } from "./document/Document";
import * as css from "./Workspace.css";

export function Workspace() {
  return (
    <div class={css.layout}>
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
    </div>
  );
}
