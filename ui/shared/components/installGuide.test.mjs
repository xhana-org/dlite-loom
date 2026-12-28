import test from "node:test";
import assert from "node:assert/strict";
import { registerHooks } from "node:module";

registerHooks({ resolve(specifier, context, next) {
  if (specifier === "./InstallGuide.css") return next("data:text/javascript,export const page='',icon='',title='',how='',install='install',fold='',more='',steps='',step='',hint='',done=''", context);
  return next(/^\.\.?\//.test(specifier) && !/\.\w+$/.test(specifier) ? specifier + ".ts" : specifier, context);
} });
globalThis.document = { createElement:tag => ({ tag, inside:[], append(...inside) { this.inside.push(...inside); } }) };
globalThis.window = new EventTarget();
globalThis.matchMedia = query => ({ matches:query === "(pointer: coarse)" });
const phone = userAgent => Object.defineProperty(globalThis, "navigator", { configurable:true, value:{ userAgent } });
const { installGuide } = await import("./InstallGuide.ts");
const all = (page, tag) => page.inside.flatMap(part => part.tag ? [...part.tag === tag ? [part] : [], ...all(part, tag)] : []);

test("the button has the browser ask once for each time it offers to, and unfolds the steps by hand otherwise", async () => {
  phone("Android");
  const page = installGuide(), [button] = all(page, "button"), [fold] = all(page, "details");
  assert.equal(all(fold, "li").length, 2, "the steps are in the fold");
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

test("an iPhone has no button, and its steps are open", () => {
  phone("iPhone");
  const page = installGuide();
  assert.deepEqual([all(page, "button").length, all(page, "details").length, all(page, "li").length], [0, 0, 2]);
});
