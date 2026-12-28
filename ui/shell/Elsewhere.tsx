import { retryNow } from "../services/host";
import * as css from "./Elsewhere.css";

/** Another window of this device (a browser tab beside the installed app) has the connection. */
export function Elsewhere() {
  return (
    <div class={css.veil} role="status">
      <div class={css.card}>
        <p class={css.text}>다른 창에서 사용 중이에요.</p>
        <button type="button" class={css.button} onClick={retryNow}>여기서 사용</button>
      </div>
    </div>
  );
}
