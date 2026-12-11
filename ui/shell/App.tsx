import { themeClass } from "../shared/tokens/theme.css";
import { Workspace } from "../screens/workspace/Workspace";
import * as css from "./App.css";

export function App() {
  return (
    <main class={[themeClass, css.root]}>
      <Workspace />
    </main>
  );
}
