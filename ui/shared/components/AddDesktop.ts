// Adding a desktop: its QR scanned, and under that its link by hand. The webgate shows it before any UI is
// there, and the UI over the app, so it is plain DOM.
import { hasCamera, scanQr } from "./QrScan";
import { make } from "./make";
import * as css from "./AddDesktop.css";

/**
 * `take` gets what was scanned or pasted, and says whether it is a desktop's link. The page moves on by itself
 * then. `back` where there is something behind to go back to.
 */
export function addDesktop(take:(link:string)=>boolean|Promise<boolean>, back?:()=>void) {
  const scan = make("button", css.scan, "QR 찍기"), input = make("input", css.input), go = make("button", css.go, "연결");
  const wrong = make("p", css.wrong), form = make("form", css.form, input, go, wrong), box = make("div", css.form, scan, form);
  scan.type = "button";
  scan.hidden = true;
  void hasCamera().then(can => { scan.hidden = !can; });
  // Inside the page, whose theme it takes.
  scan.onclick = () => scanQr(take, box);
  input.type = "url";
  input.autocomplete = "off";
  input.placeholder = "연결 링크 붙여넣기";
  input.setAttribute("aria-label", "연결 링크");
  wrong.setAttribute("role", "alert");
  input.oninput = () => { wrong.textContent = ""; };
  form.onsubmit = async event => {
    event.preventDefault();
    if (!await take(input.value)) wrong.textContent = "연결 링크가 아니에요. 데스크톱 원격 접근 창에서 복사한 링크를 붙여 넣어 주세요.";
  };
  if (back) {
    const leave = make("button", css.go, "돌아가기");
    leave.type = "button";
    leave.onclick = back;
    box.append(leave);
  }
  return box;
}
