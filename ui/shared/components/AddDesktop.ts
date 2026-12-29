// Adding a desktop: its QR scanned, and under that its link by hand. The webgate shows it before any UI is
// there, and the UI over the app, so it is plain DOM.
import { scanQr } from "./QrScan";
import { make } from "./make";
import * as css from "./AddDesktop.css";

type SvgShape = readonly [tag: "path" | "rect", attrs: Record<string, string>];

/** Exact Lucide geometries (matching @lucide/solid) drawn in plain DOM so the webgate stays free of Solid. */
const LUCIDE_SHAPES: Record<"scan-qr-code" | "clipboard-paste" | "corner-down-left", readonly SvgShape[]> = {
  "scan-qr-code": [
    ["path", { d: "M17 12v4a1 1 0 0 1-1 1h-4" }],
    ["path", { d: "M17 3h2a2 2 0 0 1 2 2v2" }],
    ["path", { d: "M17 8V7" }],
    ["path", { d: "M21 17v2a2 2 0 0 1-2 2h-2" }],
    ["path", { d: "M3 7V5a2 2 0 0 1 2-2h2" }],
    ["path", { d: "M7 17h.01" }],
    ["path", { d: "M7 21H5a2 2 0 0 1-2-2v-2" }],
    ["rect", { x: "7", y: "7", width: "5", height: "5", rx: "1" }],
  ],
  "clipboard-paste": [
    ["path", { d: "M12 14h8" }],
    ["path", { d: "M16 4h2a2 2 0 0 1 2 2v2.37" }],
    ["path", { d: "m17 17 3-3-3-3" }],
    ["path", { d: "M8 4H6a2 2 0 0 0-2 2v14a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2v-.37" }],
    ["rect", { x: "8", y: "2", width: "8", height: "4", rx: "1" }],
  ],
  "corner-down-left": [
    ["path", { d: "M20 4v7a4 4 0 0 1-4 4H4" }],
    ["path", { d: "m9 10-5 5 5 5" }],
  ],
};

function lucideIcon(name: keyof typeof LUCIDE_SHAPES, className: string) {
  const ns = "http://www.w3.org/2000/svg";
  const svg = document.createElementNS(ns, "svg");
  for (const [k, v] of Object.entries({
    class: className,
    viewBox: "0 0 24 24",
    fill: "none",
    stroke: "currentColor",
    "stroke-width": "1.75",
    "stroke-linecap": "round",
    "stroke-linejoin": "round",
    "aria-hidden": "true",
  })) svg.setAttribute(k, v);
  for (const [tag, attrs] of LUCIDE_SHAPES[name]) {
    const el = document.createElementNS(ns, tag);
    for (const [k, v] of Object.entries(attrs)) el.setAttribute(k, v);
    svg.append(el);
  }
  return svg;
}

/**
 * `take` gets what was scanned or pasted, and says whether it is a desktop's link. The page moves on by itself
 * then. `back` where there is something behind to go back to.
 */
export function addDesktop(take:(link:string)=>boolean|Promise<boolean>, back?:()=>void) {
  const scan = make("button", css.scan, lucideIcon("scan-qr-code", css.icon), "QR 촬영하기");
  const input = make("input", css.input);
  const pasteBtn = make("button", css.paste, lucideIcon("clipboard-paste", css.icon));
  const submit = make("button", css.submit, lucideIcon("corner-down-left", css.icon));
  const field = make("div", css.field, input, pasteBtn, submit);
  const wrong = make("p", css.wrong), form = make("form", css.form, field, wrong), box = make("div", css.form, scan, form);
  const syncSubmit = () => { submit.disabled = !input.value.trim(); };
  scan.type = "button";
  // Inside the page, whose theme it takes.
  scan.onclick = () => scanQr(take, box);
  pasteBtn.type = "button";
  pasteBtn.setAttribute("aria-label", "클립보드에서 붙여넣기");
  pasteBtn.onclick = async () => {
    try {
      const text = (await navigator.clipboard?.readText())?.trim();
      if (text) {
        input.value = text;
        wrong.textContent = "";
        syncSubmit();
      }
      input.focus();
    } catch {
      input.focus();
    }
  };
  submit.type = "submit";
  submit.setAttribute("aria-label", "연결");
  syncSubmit();
  input.type = "url";
  input.autocomplete = "off";
  input.placeholder = "연결 링크 붙여넣기";
  input.setAttribute("aria-label", "연결 링크");
  wrong.setAttribute("role", "alert");
  input.oninput = () => { wrong.textContent = ""; syncSubmit(); };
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
