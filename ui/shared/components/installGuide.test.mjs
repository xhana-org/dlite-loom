import test from "node:test";
import assert from "node:assert/strict";
import { registerHooks } from "node:module";

registerHooks({ resolve(specifier, context, next) {
  if (specifier === "./InstallGuide.css") {
    const names = ["page", "brand", "icon", "brandName", "head", "title", "subtitle", "how", "install", "fold", "more", "already", "steps", "step", "stepBody", "text", "label", "key", "glyph", "sep", "hint", "done", "animUp", "animDown", "animPlus", "animDot1", "animDot2", "animDot3"];
    return next("data:text/javascript," + names.map(n => `export const ${n}='${n}';`).join(""), context);
  }
  return next(/^\.\.?\//.test(specifier) && !/\.\w+$/.test(specifier) ? specifier + ".ts" : specifier, context);
} });
const el = tag => ({ tag, attrs:{}, inside:[], setAttribute(k, v) { this.attrs[k] = v; }, append(...inside) { this.inside.push(...inside); } });
globalThis.document = { createElement:el, createElementNS:(_ns, tag) => el(tag) };
globalThis.window = new EventTarget();
globalThis.matchMedia = query => ({ matches:query === "(pointer: coarse)" });
const phone = userAgent => Object.defineProperty(globalThis, "navigator", { configurable:true, value:{ userAgent } });
const { installGuide } = await import("./InstallGuide.ts");
const all = (page, tag) => page.inside.flatMap(part => part.tag ? [...part.tag === tag ? [part] : [], ...all(part, tag)] : []);

test("the button has the browser ask once for each time it offers to, and unfolds the steps by hand otherwise", async () => {
  phone("Android");
  const page = installGuide("scan"), [button] = all(page, "button"), [fold] = all(page, "details");
  assert.equal(all(fold, "li").length, 2, "the steps are in the fold");
  assert.deepEqual(all(fold, "svg").map(s => s.attrs["data-icon"]), ["ellipsis-vertical", "monitor-down"]);
  assert.ok(!fold.open);
  let asked = 0;
  const offer = () => window.dispatchEvent(Object.assign(new Event("beforeinstallprompt"), { prompt:async () => { asked++; }, userChoice:Promise.resolve({ outcome:"dismissed" }) }));
  offer();
  assert.ok(!fold.open, "an offer changes nothing by itself");
  button.onclick();
  assert.deepEqual([asked, !!fold.open], [1, false]);
  button.onclick();
  assert.deepEqual([asked, !!fold.open], [1, true], "used up");
  offer();
  button.onclick();
  assert.equal(asked, 2);
});

test("an iPhone has no button, and its steps are open with Lucide icons", () => {
  phone("iPhone");
  const page = installGuide("scan");
  assert.deepEqual([all(page, "button").length, all(page, "li").length], [0, 2]);
  assert.deepEqual(all(page, "details").flatMap(fold => all(fold, "li")), [], "no step is in a fold");
  assert.deepEqual(all(page, "svg").map(s => s.attrs["data-icon"]), ["square-arrow-up-exit", "ellipsis", "square-plus", "chevron-right"]);
});

test("who has the app already unfolds how to register in it, on either phone", () => {
  for (const [agent, register, lines] of [
    ["iPhone", "scan", ["기본 카메라 대신 앱 사이드바 하단의", "QR 촬영으로 등록해 주세요"]],
    ["Android", "scan", ["기본 카메라 대신 앱 사이드바 하단의", "QR 촬영으로 등록해 주세요"]],
    ["iPhone", "code", ["홈 화면의 앱을 열고", "데스크톱 원격 접근 창의 코드를 입력해 주세요"]],
  ]) {
    phone(agent);
    const fold = all(installGuide(register), "details").at(-1);
    assert.ok(!fold.open);
    assert.deepEqual([all(fold, "summary"), all(fold, "p")].map(parts => parts.map(part => part.textContent ?? part.inside.join(""))),
      [["이미 설치되어 있다면"], lines]);
  }
});
