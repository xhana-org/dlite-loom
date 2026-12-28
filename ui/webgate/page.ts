// What the public site shows until a UI is open, and opening one. The webgate draws before any UI's
// code is there, so this is plain DOM.
import { address, type Kept } from "../services/webgate/uiBundle";
import { themeClass } from "../shared/tokens/theme.css";
import * as css from "./page.css";

const page = document.createElement("div");
// The theme is on this element, not the root: that one belongs to the UI, which may be of another version.
page.className = `${themeClass} ${css.page}`;
const mark = document.createElement("span");
mark.className = css.mark;
const text = document.createElement("p");
text.className = css.text;
text.setAttribute("role", "status");
const actions = document.createElement("div");
actions.className = css.actions;
page.append(mark, text, actions);
let mounted = false;

/** Shows `words` and nothing to press, over the UI when one is open. */
export function say(words:string) {
  text.textContent = words;
  actions.replaceChildren();
  if (!page.isConnected) document.body.append(page);
}
/** Leaves the page to the UI, when one is open. */
export function lower() { if (mounted) page.remove(); }

export const button = (label:string, press:()=>void) => put(label, press, css.button);
/** One of several to choose from. */
export const choice = (label:string, press:()=>void) => put(label, press, css.choice);
function put(label:string, press:()=>void, look:string) {
  const made = document.createElement("button");
  made.className = look;
  made.textContent = label;
  made.onclick = press;
  actions.append(made);
}

/**
 * Asks over the page and answers the choice pressed, or "" when the question is put away. One with a
 * `href` opens it and leaves the question up. A question still up is taken away and never answered.
 */
export function ask(title:string, words:string, choices:(string|{ label:string; href:string })[]) {
  page.querySelector("dialog")?.remove();
  const box = document.createElement("dialog");
  box.className = css.question;
  box.setAttribute("role", "alertdialog");
  box.setAttribute("aria-label", title);
  const head = document.createElement("strong");
  head.textContent = title;
  const body = document.createElement("p");
  body.className = css.text;
  body.textContent = words;
  box.append(head, body, ...choices.map(choice => {
    if (typeof choice !== "string") return Object.assign(document.createElement("a"), {
      className:css.advised, textContent:choice.label, href:choice.href, target:"_blank", rel:"noopener",
    });
    return Object.assign(document.createElement("button"), {
      className:css.choice, textContent:choice, onclick:() => box.close(choice),
    });
  }));
  page.append(box);
  box.showModal();
  return new Promise<string>(resolve => { box.onclose = () => { box.remove(); resolve(box.returnValue); }; });
}

/** A home-screen app that does not share the browser's storage (iOS) takes the link by hand. `take` says whether it is one. */
export function linkField(take:(link:string)=>boolean) {
  const input = document.createElement("input");
  input.className = css.input;
  input.type = "url";
  input.placeholder = "연결 링크 붙여넣기";
  input.setAttribute("aria-label", "연결 링크");
  actions.append(input);
  button("연결", () => {
    if (!take(input.value)) text.textContent = "Easy Connect 링크가 아니에요. QR로 연 페이지에서 복사한 링크를 붙여 넣어 주세요.";
  });
}

/** Opens a kept UI in this page, in place of this one's own. Rejects when it does not open. */
export async function mount({ entry, css:sheets }:Kept) {
  await Promise.all(sheets.map(path => new Promise((resolve, reject) => {
    const link = document.createElement("link");
    link.rel = "stylesheet";
    link.href = address(path);
    link.onload = resolve;
    link.onerror = reject;
    document.head.append(link);
  })));
  // Its first screen is drawn by the time this is done (ui/shell/main.tsx).
  await import(/* @vite-ignore */ address(entry));
  mounted = true;
  lower();
}
