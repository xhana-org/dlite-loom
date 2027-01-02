// The page a phone's browser gets in place of the app: how to install it. The webgate shows it before any
// UI is there, and a desktop's own page (Private Connect) in place of registering, so it is plain DOM.
import { installWay, manualInstall, type InstallIcon, type InstallStep, type InstallStepPart } from "../platform/install";
import { make } from "./make";
import * as css from "./InstallGuide.css";

type SvgShape = readonly [tag: "path" | "circle" | "rect", attrs: Record<string, string>, anim?: string];

/** Exact Lucide geometries (matching @lucide/solid) drawn in plain DOM so the webgate stays free of Solid. */
const LUCIDE_SHAPES: Record<InstallIcon, readonly SvgShape[]> = {
  "square-arrow-up-exit": [
    ["path", { d: "M12 13V3" }, css.animUp],
    ["path", { d: "m16 7-4-4-4 4" }, css.animUp],
    ["path", { d: "M6.33 3H5a2 2 0 0 0-2 2v14a2 2 0 0 0 2 2h14a2 2 0 0 0 2-2V5a2 2 0 0 0-2-2h-1.33" }],
  ],
  ellipsis: [
    ["circle", { cx: "12", cy: "12", r: "1" }, css.animDot2],
    ["circle", { cx: "19", cy: "12", r: "1" }, css.animDot3],
    ["circle", { cx: "5", cy: "12", r: "1" }, css.animDot1],
  ],
  "square-plus": [
    ["rect", { width: "18", height: "18", x: "3", y: "3", rx: "2" }],
    ["path", { d: "M8 12h8" }, css.animPlus],
    ["path", { d: "M12 8v8" }, css.animPlus],
  ],
  "chevron-right": [
    ["path", { d: "m9 18 6-6-6-6" }],
  ],
  "ellipsis-vertical": [
    ["circle", { cx: "12", cy: "12", r: "1" }, css.animDot2],
    ["circle", { cx: "12", cy: "5", r: "1" }, css.animDot1],
    ["circle", { cx: "12", cy: "19", r: "1" }, css.animDot3],
  ],
  "monitor-down": [
    ["path", { d: "M12 13V7" }, css.animDown],
    ["path", { d: "m15 10-3 3-3-3" }, css.animDown],
    ["rect", { width: "20", height: "14", x: "2", y: "3", rx: "2" }],
    ["path", { d: "M12 17v4" }],
    ["path", { d: "M8 21h8" }],
  ],
};

function lucideIcon(name: InstallIcon, className: string) {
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
    "data-icon": name,
  })) svg.setAttribute(k, v);
  for (const [tag, attrs, anim] of LUCIDE_SHAPES[name]) {
    const el = document.createElementNS(ns, tag);
    for (const [k, v] of Object.entries(attrs)) el.setAttribute(k, v);
    if (anim) el.setAttribute("class", anim);
    svg.append(el);
  }
  return svg;
}

function renderPart(part: InstallStepPart): Node {
  switch (part.kind) {
    case "text": return make("span", css.text, part.text);
    case "label": return make("span", css.label, part.text);
    case "icon": return make("span", css.key, lucideIcon(part.name, css.glyph));
    case "sep": return lucideIcon(part.name, css.sep);
  }
}

function renderStep(step: InstallStep) {
  return make("li", css.step, make("span", css.stepBody, ...step.map(renderPart)));
}

/** How the app registers once it is there: over Easy Connect it scans a desktop's QR; over Private Connect it is of that desktop already. */
const REGISTER = {
  scan: ["기본 카메라 대신 앱 사이드바 하단의", "QR 촬영으로 등록해 주세요"],
  code: ["홈 화면의 앱을 열고", "데스크톱 원격 접근 창의 코드를 입력해 주세요"],
};

export function installGuide(register:keyof typeof REGISTER) {
  const icon = make("img", css.icon);
  icon.src = "icons/loom-apple-touch-180.png";
  icon.alt = "";
  const brand = make("div", css.brand, icon, make("span", css.brandName, "DliteLoom"));
  const head = make("header", css.head,
    make("h1", css.title, "PWA 모바일 앱 설치 안내"),
    make("p", css.subtitle, "(Progressive Web App)"));
  const { steps, asks } = manualInstall();
  const manual = make("div", css.how,
    make("ol", css.steps, ...steps.map(renderStep)),
    make("p", css.hint, "안보인다면 Chrome 또는 Safari에서 진행해 주세요."));
  return make("div", css.page, brand, head,
    ...asks ? pressed(manual) : [manual],
    make("p", css.done, "설치 후, 앱을 확인해 주세요"),
    // A browser cannot always tell that the app is there already, so the user says so.
    make("details", css.fold, make("summary", css.already, "이미 설치되어 있다면"),
      ...REGISTER[register].map(line => make("p", css.hint, line))));
}

/** A button that has the browser ask, over the steps by hand, folded: those are what it shows when the browser would not. */
function pressed(manual:HTMLElement) {
  const install = make("button", css.install, "앱 설치하기"), fold = make("details", css.fold, make("summary", css.more, "수동 설치 안내"), manual);
  install.onclick = () => {
    const way = installWay();
    if (way.kind === "prompt") void way.install(); else fold.open = true;
  };
  return [install, fold];
}
