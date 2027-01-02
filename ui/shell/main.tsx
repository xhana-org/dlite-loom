import { render } from "@solidjs/web";
import "./global.css";
import { App } from "./App";
import { desktop } from "../services/native";
import { loadReader } from "../shared/components/QrScan";
import { followVisibleArea } from "../shared/platform/visibleArea";

const root = document.getElementById("root");
if (!root) throw new Error("#root not found");

// 앱 전역 입력창·코드창에서 브라우저 맞춤법 검사를 끈다(문서 루트에서 모든 입력으로 상속된다).
document.documentElement.spellcheck = false;
followVisibleArea();

if (import.meta.env.DEV) void import("./devDiagnostics");
// 앱이 메뉴를 두지 않은 자리의 웹뷰 기본 메뉴(뒤로·새로고침·인쇄 등)는 막는다. 앱 메뉴는
// screens/workspace/interactions/menus에 모여 있다. 글 입력칸은 잘라내기·붙여넣기가 쓸모 있어
// 남기고, 개발 빌드는 '검사'(DevTools)로 가는 길이라 남긴다(docs/ui/UI-Architecture.md UI 4-5).
else window.addEventListener("contextmenu", (e) => {
  const el = e.target instanceof Element ? e.target : e.target instanceof Node ? e.target.parentElement : null;
  if (el?.closest("[data-native-context-menu]")) return;
  if (!(el instanceof HTMLElement && (el.isContentEditable || /^(INPUT|TEXTAREA|SELECT)$/.test(el.tagName))))
    e.preventDefault();
});
// The home-screen app keeps its shell for when the desktop is out of reach (public/sw.js). The
// webgate has registered it for its own page.
if (!desktop && !globalThis.loomWebgate && import.meta.env.PROD && "serviceWorker" in navigator)
  void navigator.serviceWorker.register("sw.js").then(keepWayOut).catch(() => {});

/** Going to another desktop must work with this page's own off, so what that takes is got while it is there. */
async function keepWayOut() {
  const { serviceWorker } = navigator;
  // Only what passes through the service worker is kept.
  if (!serviceWorker.controller)
    await new Promise(resolve => serviceWorker.addEventListener("controllerchange", resolve, { once:true }));
  await Promise.all([loadReader(), import("../services/host/easy")]);
}
render(() => <App />, root, undefined, {
  onError: (error) => {
    console.error(error);
  },
});
