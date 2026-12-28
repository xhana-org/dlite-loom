// The page a phone's browser gets in place of the app: how to install it. The webgate shows it before any
// UI is there, and a desktop's own page (Private Connect) in place of registering, so it is plain DOM.
import { installWay, watchInstall } from "../platform/install";
import { make } from "./make";
import * as css from "./InstallGuide.css";

export function installGuide() {
  const icon = make("img", css.icon), how = make("div", css.how);
  icon.src = "icons/loom-apple-touch-180.png";
  icon.alt = "";
  function draw() {
    const way = installWay();
    if (way.kind === "prompt") {
      const install = make("button", css.install, "앱 설치하기");
      install.onclick = () => void way.install();
      how.replaceChildren(install);
    } else if (way.kind === "manual") how.replaceChildren(
      make("ol", css.steps, ...way.steps.map(step => make("li", css.step, step))),
      make("p", css.hint, "그런 메뉴가 없으면 이 주소를 Chrome이나 Safari에서 열어 주세요."));
  }
  draw();
  watchInstall(draw);
  return make("div", css.page, icon,
    make("h1", css.title, "홈 화면에 앱을 추가해 주세요"),
    how,
    make("p", css.done, "앱에서 등록을 이어가 주세요"));
}
