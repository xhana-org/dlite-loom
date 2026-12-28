import { createSignal } from "solid-js";
import { openEasyLink } from "../../shared/state/hostNavigation";
import * as css from "./EasyLink.css";

// Taking an Easy Connect link by hand: the home-screen app on iOS does not share the browser's
// storage and opens without the QR link, so the link copied in the browser is pasted here.

export function LinkPaste() {
  const [text, setText] = createSignal("");
  const [wrong, setWrong] = createSignal(false);
  async function submit(event: SubmitEvent) {
    event.preventDefault();
    const valid = await openEasyLink(text());
    setWrong(() => !valid);
  }
  return (
    <form class={css.form} onSubmit={submit}>
      <label>연결 링크
        <input type="url" autocomplete="off" required value={text()} placeholder="https://…#h=…"
          onInput={(event) => { setText(() => event.currentTarget.value); setWrong(() => false); }}/>
      </label>
      <button class={css.primary} type="submit" disabled={!text().trim()}>연결</button>
      {wrong() && <p class={css.danger} role="alert">Easy Connect 링크가 아니에요. QR로 연 페이지에서 복사한 링크를 붙여 넣어 주세요.</p>}
    </form>
  );
}

/** Say why a link is needed and take one. `back` where there is something behind to go back to. */
export function NeedLink(props: { message: string; back?: () => void }) {
  return (
    <div class={css.page}>
      <div class={css.card}>
        <h1>DliteLoom 원격 연결</h1>
        <p>{props.message}</p>
        <p>홈 화면 앱이라면, QR로 연 브라우저 페이지의 "연결 링크 복사"로 복사한 링크를 붙여 넣으세요.</p>
        <LinkPaste/>
        {props.back && <button type="button" onClick={() => props.back?.()}>돌아가기</button>}
      </div>
    </div>
  );
}
