// The page a phone's browser gets in place of the app: how to install it. The webgate shows it before any
// UI is there, and a desktop's own page (Private Connect) in place of registering, so it is plain DOM.
import { installWay, manualInstall } from "../platform/install";
import { make } from "./make";
import * as css from "./InstallGuide.css";

export function installGuide() {
  const icon = make("img", css.icon);
  icon.src = "icons/loom-apple-touch-180.png";
  icon.alt = "";
  const { steps, asks } = manualInstall();
  const manual = make("div", css.how,
    make("ol", css.steps, ...steps.map(step => make("li", css.step, step))),
    make("p", css.hint, "그런 메뉴가 없으면 이 주소를 Chrome이나 Safari에서 열어 주세요."));
  return make("div", css.page, icon,
    make("h1", css.title, "홈 화면에 앱을 추가해 주세요"),
    ...asks ? pressed(manual) : [manual],
    make("p", css.done, "앱에서 등록을 이어가 주세요"));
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
