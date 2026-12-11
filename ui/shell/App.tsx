import { themeClass } from "../shared/tokens/theme.css";
import * as css from "./App.css";

export function App() {
  return <main class={[themeClass, css.root]}>D-light Rig</main>;
}
