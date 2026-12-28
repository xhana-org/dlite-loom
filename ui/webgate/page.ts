// What the public site shows until a UI is open, and opening one. The webgate draws before any UI's
// code is there, so this is plain DOM.
import { address, type Kept } from "../services/webgate/uiBundle";
import * as led from "../shared/components/Led.css";
import * as start from "../shared/components/StartScreen.css";
import type { LedState } from "../shared/interactions/dialog";
import { inStep } from "../shared/tokens/startup";
import { themeClass } from "../shared/tokens/theme.css";
import * as css from "./page.css";

function make<K extends keyof HTMLElementTagNameMap>(tag:K, look:string, ...inside:(Node|string)[]) {
  const made = document.createElement(tag);
  made.className = look;
  made.append(...inside);
  return made;
}
/** Lucide's chevron-down. Its component would bring Solid along, three times this page's own code. */
function chevron() {
  const svg = document.createElementNS("http://www.w3.org/2000/svg", "svg"), path = document.createElementNS(svg.namespaceURI, "path");
  for (const [name, value] of Object.entries({ viewBox:"0 0 24 24", fill:"none", stroke:"currentColor", "stroke-width":"1.5", "stroke-linecap":"round", "stroke-linejoin":"round", "aria-hidden":"true" }))
    svg.setAttribute(name, value);
  path.setAttribute("d", "m6 9 6 6 6-6");
  svg.append(path);
  return svg;
}

const glow = make("span", start.glow);
inStep(glow);
const logo = make("span", `${start.logo} ${start.enter}`, glow);
const device = make("div", css.actions);
const text = make("p", start.caption);
text.setAttribute("role", "status");
const actions = make("div", css.actions);
// The theme is on this element, not the root: that one belongs to the UI, which may be of another version.
const page = make("div", `${themeClass} ${css.page} ${start.lift}`,
  make("div", start.screen, make("div", start.center, logo, make("div", start.below, device, text, actions))));
let mounted = false;

/** Shows `words` under the desktop's name and nothing to press, over the UI when one is open. */
export function say(words:string) {
  text.textContent = words;
  actions.replaceChildren();
  if (!page.isConnected) document.body.append(page);
}
/** Leaves the page to the UI, when one is open. */
export function lower() { if (mounted) page.remove(); }

export type Device = { name:string; /** Left out for the one this page is on. */ go?:()=>void };
/**
 * Says which desktop this page is on, the first of `all`. Pressed, it shows them all, to go to another:
 * `unfolded` hears that. Answers what sets their lights, in the same order.
 */
export function devices(all:Device[], unfolded:()=>void) {
  const lights = all.map(() => make("span", led.led));
  const list = make("div", css.list, ...all.map(({ name, go }, i) => {
    const row = make("button", `${start.press} ${css.row}`, lights[i]!, make("span", start.name, name));
    row.onclick = () => { fold(true); go?.(); };
    return row;
  }));
  const more = all.length > 1;
  const shown = make("button", start.device, make("span", start.name, all[0]!.name), ...more ? [chevron()] : []);
  shown.disabled = !more;
  shown.onclick = () => { fold(!list.hidden); if (!list.hidden) unfolded(); };
  function fold(away:boolean) {
    list.hidden = away;
    shown.ariaExpanded = String(!away);
    text.hidden = actions.hidden = !away;
  }
  fold(true);
  device.replaceChildren(shown, list);
  return (states:LedState[]) => states.forEach((state, i) => { lights[i]!.dataset.state = state; });
}

export function button(label:string, press:()=>void) {
  const made = make("button", start.press, label);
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
  body.className = css.words;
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
}
