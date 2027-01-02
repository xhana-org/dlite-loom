// What the public site shows until a UI is open, and opening one. The webgate draws before any UI's
// code is there, so this is plain DOM.
import { address, type Kept } from "../services/webgate/uiBundle";
import * as led from "../shared/components/Led.css";
import { addDesktop } from "../shared/components/AddDesktop";
import { installGuide } from "../shared/components/InstallGuide";
import { make } from "../shared/components/make";
import { scanQr } from "../shared/components/QrScan";
import * as start from "../shared/components/StartScreen.css";
import type { LedState } from "../shared/interactions/dialog";
import { inStep, splashBackground } from "../shared/tokens/startup";
import { themeClass } from "../shared/tokens/theme.css";
import * as css from "./page.css";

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
const page = make("div", `${themeClass} ${css.page}`,
  make("div", start.screen, make("div", start.center, logo, make("div", start.below, device, text, actions))));
let mounted = false;
/** The browser's bar takes this page's color while it is up, and gets back the one the UI gave it. */
const bar = document.querySelector<HTMLMetaElement>('meta[name="theme-color"]')!;
let barUnder = "";

/** Shows `words` under the desktop's name and nothing to press, over the UI when one is open. */
export function say(words:string) {
  text.textContent = words;
  actions.replaceChildren();
  if (page.isConnected) return;
  barUnder = bar.content;
  bar.content = splashBackground;
  document.body.append(page);
}
/** Leaves the page to the UI, when one is open. */
export function lower() {
  if (!mounted || !page.isConnected) return;
  page.remove();
  bar.content = barUnder;
}

/**
 * Says which desktop this page is on. Pressed, it shows the others under it, to go to with `go`: `unfolded`
 * hears that. Answers what draws them all, that one first.
 */
export function devices(go:(()=>void)[], unfolded:()=>void) {
  const rows = [undefined, ...go].map(go => {
    const light = make("span", led.led), name = make("span", start.name), row = make("button", `${start.press} ${css.row}`, light, name);
    row.onclick = () => { fold(true); go?.(); };
    return { light, name, row };
  });
  const list = make("div", css.list, ...rows.map(({ row }) => row));
  const more = go.length > 0, current = make("span", start.name);
  const shown = make("button", start.device, current, ...more ? [chevron()] : []);
  shown.disabled = !more;
  shown.onclick = () => { fold(!list.hidden); if (!list.hidden) unfolded(); };
  function fold(away:boolean) {
    list.hidden = away;
    shown.ariaExpanded = String(!away);
    text.hidden = actions.hidden = !away;
  }
  fold(true);
  device.replaceChildren(shown, list);
  return (all:{ name:string; state:LedState }[]) => {
    current.textContent = all[0]!.name;
    all.forEach(({ name, state }, i) => { rows[i]!.name.textContent = name; rows[i]!.light.dataset.state = state; });
  };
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

/** Takes a desktop's link here. `take` says whether it is one. */
export function askLink(take:(link:string)=>boolean) { actions.append(addDesktop(take)); }

/** Scans a desktop's QR over the page, not in `actions`: connecting goes on meanwhile and redraws those. */
export const scan = (take:(link:string)=>boolean) => scanQr(take, page);

/** Shows how to install the app, in place of everything else. */
export function guide() {
  page.replaceChildren(installGuide("scan"));
  document.body.append(page);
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
