import { createHash } from "node:crypto";
import { readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import type { Plugin } from "vite";
import tauri from "../../app/tauri.conf.json" with { type: "json" };

const sha256 = (bytes: string | Buffer) => createHash("sha256").update(bytes).digest("hex");
/** Where a page says which UI it runs (index.html, read by ui/services/host/version.ts). */
const SLOT = "%LOOM_VERSION%";

/**
 * Writes `bundle.json`, the list a device takes this UI by (ui/services/webgate/uiBundle.ts): its version and
 * all the build put in `assets/`. The version is the app's. Only a build in the mode `dev`, which `tauri dev`
 * makes as it starts, adds `-dev-` and a hash of the files, and nothing else tells the two apart.
 */
export function writeBundle(): Plugin {
  let dist = "", mode = "";
  return {
    name: "loom-ui-bundle",
    configResolved(config) { dist = join(config.root, config.build.outDir); mode = config.mode; },
    writeBundle(_, output) {
      const chunks = Object.values(output).filter(file => file.type === "chunk");
      /** The chunk of a source file, and its files: all it imports, and their stylesheets. */
      const reach = (source: string) => {
        const root = chunks.find(chunk => chunk.moduleIds.some(id => id.endsWith(source)));
        if (!root) return this.error(`${source} was not built`);
        const scripts = new Set([root.fileName]), css = new Set<string>();
        for (const name of scripts) {
          const chunk = output[name];
          if (chunk?.type !== "chunk") continue;
          chunk.imports.forEach(each => scripts.add(each));
          chunk.viteMetadata?.importedCss.forEach(sheet => css.add(sheet));
        }
        return { entry: root.fileName, css: [...css], files: [...scripts, ...css] };
      };
      const { entry, css, files } = reach("/ui/shell/main.tsx");
      // What the page loads on its way to the workspace.
      const first = [...new Set([...files, ...reach("/ui/shell/MainShell.tsx").files, ...reach("/ui/services/host/easy.ts").files])];
      const all = Object.fromEntries(Object.values(output).filter(file => file.fileName.startsWith("assets/")).map(file => {
        const bytes = Buffer.from(file.type === "chunk" ? file.code : file.source);
        return [file.fileName, [bytes.length, sha256(bytes)]] as const;
      }).sort(([a], [b]) => a < b ? -1 : 1));
      const version = mode === "dev" ? `${tauri.version}-dev-${sha256(JSON.stringify(all)).slice(0, 8)}` : tauri.version;
      writeFileSync(join(dist, "bundle.json"), JSON.stringify({ version, entry, css, first, files: all }));
      const page = join(dist, "index.html");
      writeFileSync(page, readFileSync(page, "utf8").replace(SLOT, version));
    },
    // The development server's page belongs to a host that serves what was built last.
    transformIndexHtml(html, { server }) {
      if (!server) return html;
      let version = "";
      try { version = JSON.parse(readFileSync(join(dist, "bundle.json"), "utf8")).version; } catch { /* none was built, and the host says none */ }
      return html.replace(SLOT, version);
    },
  };
}
