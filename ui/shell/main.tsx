import { render } from "@solidjs/web";
import "./global.css";
import { App } from "./App";

const root = document.getElementById("root");
if (!root) throw new Error("#root not found");

if (import.meta.env.DEV) void import("./devDiagnostics");
// 앱이 메뉴를 두지 않은 자리의 웹뷰 기본 메뉴(뒤로·새로고침·인쇄 등)는 막는다. 앱 메뉴는
// screens/workspace/interactions/menus에 모여 있다. 글 입력칸은 잘라내기·붙여넣기가 쓸모 있어
// 남기고, 개발 빌드는 '검사'(DevTools)로 가는 길이라 남긴다(docs/sui/when_ui_freeze.md).
else window.addEventListener("contextmenu", (e) => {
  const t = e.target;
  if (!(t instanceof HTMLElement && (t.isContentEditable || /^(INPUT|TEXTAREA|SELECT)$/.test(t.tagName))))
    e.preventDefault();
});
render(() => <App />, root, undefined, {
  onError: (error) => {
    console.error(error);
  },
});
