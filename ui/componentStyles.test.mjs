import assert from "node:assert/strict";
import { existsSync, readFileSync, readdirSync } from "node:fs";
import { basename, join } from "node:path";
import test from "node:test";

const root = import.meta.dirname;
test("each UI component uses its own colocated stylesheet", () => {
  for (const path of readdirSync(root, { recursive: true })) {
    if (!path.endsWith(".tsx") || path === join("shell", "main.tsx")) continue;
    const name = basename(path, ".tsx");
    const source = readFileSync(join(root, path), "utf8");
    assert.ok(existsSync(join(root, path.slice(0, -4) + ".css.ts")), path);
    const styles = [...source.matchAll(/(?:import|from)\s+["']([^"']+\.css)["']/g)]
      .map(match => match[1])
      .filter(specifier => !specifier.endsWith("/tokens/theme.css"));
    assert.deepEqual(styles, ["./" + name + ".css"], path);
    assert.doesNotMatch(source, /\bref=\{[^{}]*=>\s*\{[^{}]*\bcreate(?:RenderEffect|Effect|Memo|Root)\s*\(/, path);
    assert.doesNotMatch(source, /\sstyle\s*=\s*[{<"']/, path);
  }
});
