import { createHash } from "node:crypto";
import { writeFileSync } from "node:fs";
import { join } from "node:path";
import type { Plugin } from "vite";

/** Writes `bundle.json`, the list a device takes this UI by (ui/services/webgate/uiBundle.ts): all the build put in `assets/`. */
export function writeBundle(): Plugin {
  return {
    name: "loom-ui-bundle",
    apply: "build",
    writeBundle({ dir }, output) {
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
      const all = Object.values(output).filter(file => file.fileName.startsWith("assets/")).map(file => {
        const bytes = Buffer.from(file.type === "chunk" ? file.code : file.source);
        return [file.fileName, [bytes.length, createHash("sha256").update(bytes).digest("hex")]] as const;
      }).sort(([a], [b]) => a < b ? -1 : 1);
      writeFileSync(join(dir!, "bundle.json"), JSON.stringify({ entry, css, first, files: Object.fromEntries(all) }));
    },
  };
}
