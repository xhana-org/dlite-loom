import { defineConfig } from "vite";
import solid from "@solidjs/vite-plugin";
import { vanillaExtractPlugin } from "@vanilla-extract/vite-plugin";

import { writeBundle } from "./ui/shell/writeBundle.ts";
import { pageIdentity } from "./ui/shell/pageIdentity.ts";

const host = process.env.TAURI_DEV_HOST;
/** The host (app/host) the dev page talks to. The Host header is kept so the host sees a loopback page. */
const target = `http://127.0.0.1:${process.env.LOOM_HOST_PORT || 47841}`;

/** Wraps `:hover` rules in `@media (hover: hover) and (pointer: fine)` so touch devices never get stuck in hover state after tapping. */
function hoverOnlyWhenSupported() {
  return {
    postcssPlugin: "loom-hover-media",
    Rule(rule: { selector: string; selectors: string[]; parent: any; clone: (props: any) => any; after: (node: any) => void; replaceWith: (node: any) => void }, { AtRule }: { AtRule: new (props: { name: string; params: string }) => any }) {
      if (!rule.selector.includes(":hover")) return;
      for (let p = rule.parent; p; p = p.parent) {
        if (p.type === "atrule" && p.name === "media" && String(p.params).includes("hover")) return;
      }
      const hoverSelectors = rule.selectors.filter(s => s.includes(":hover"));
      const otherSelectors = rule.selectors.filter(s => !s.includes(":hover"));
      if (!hoverSelectors.length) return;
      const media = new AtRule({ name: "media", params: "(hover: hover) and (pointer: fine)" });
      media.append(rule.clone({ selectors: hoverSelectors }));
      if (otherSelectors.length) {
        rule.selectors = otherSelectors;
        rule.after(media);
      } else {
        rule.replaceWith(media);
      }
    },
  };
}

/** Not for the UI that `tauri dev` builds for devices (the mode `dev`, ui/shell/writeBundle.ts): it is as small as a release's. */
const debug = (mode: string) => mode !== "dev" && !!process.env.TAURI_ENV_DEBUG;

export default defineConfig(({ mode }) => ({
  css: {
    postcss: {
      plugins: [hoverOnlyWhenSupported()],
    },
  },
  plugins: [solid(), vanillaExtractPlugin(), writeBundle(), pageIdentity()],
  clearScreen: false,
  server: {
    port: 1420,
    strictPort: true,
    host: host || false,
    hmr: host ? { protocol: "ws", host, port: 1421 } : undefined,
    proxy: {
      "/ws": { target, ws: true },
    },
    watch: { ignored: ["**/app/**", "**/target/**", "**/sample-docs/**"] },
  },
  envPrefix: ["VITE_", "TAURI_ENV_"],
  // Relative URLs: the host serves these files at its root, an Easy Connect page out of its own cache
  // (`b/`, ui/services/webgate/uiBundle.ts).
  base: "./",
  build: {
    target: "es2022",
    minify: debug(mode) ? false : "oxc",
    sourcemap: debug(mode),
  },
}));
