import assert from "node:assert/strict";
import { registerHooks } from "node:module";
import test from "node:test";

const hooks = registerHooks({
  resolve(id, ctx, next) {
    if (ctx.parentURL?.endsWith("/fileDocument.ts")) {
      if (id === "../../../services/files") return next("data:text/javascript,export const previewPath = async () => null", ctx);
      if (id === "../../../services/git") return next("data:text/javascript,export const gitPatch = async () => null", ctx);
      if (id === "../../../shared/state/gitOverviews") return next("data:text/javascript,export const currentGitOverviews=()=>({});export const gitChangeForFile=()=>null;export const normalizeFsPath=p=>p;", ctx);
    }
    return next(id, ctx);
  },
});
const { resolveFileMode } = await import("./fileDocument.ts");
hooks.deregister();

test("resolveFileMode shows full source with inline diff by default, hunk-only diff only when chosen", () => {
  assert.equal(resolveFileMode({ mode: "auto", source: null }, true), "source");
  assert.equal(resolveFileMode({ mode: "auto", source: null }, false), "source");
  assert.equal(resolveFileMode({ mode: "source", source: null }, true), "source");
  assert.equal(resolveFileMode({ mode: "diff", source: null }, true), "diff");
  assert.equal(resolveFileMode({ mode: "diff", source: null }, false), "source");
});
