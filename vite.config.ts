import { defineConfig } from "vite";
import solid from "@solidjs/vite-plugin";
import { vanillaExtractPlugin } from "@vanilla-extract/vite-plugin";

import manifest from "./ui/shell/manifest.json" with { type: "json" };
import { splashBackground } from "./ui/shared/tokens/startup.ts";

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

export default defineConfig(({ command }) => {
// The dev server's page, and the site Cloudflare builds from `dev`, say they are the development app.
const name = command === "serve" || process.env.WORKERS_CI_BRANCH === "dev" ? "DliteLoom Dev" : "DliteLoom";
const manifestSource = JSON.stringify({
  ...manifest, name, short_name: name, background_color: splashBackground, theme_color: splashBackground,
});
return {
  css: {
    postcss: {
      plugins: [hoverOnlyWhenSupported()],
    },
  },
  plugins: [solid(), vanillaExtractPlugin(), {
    name: "loom-app-colors",
    transformIndexHtml: html => html.replaceAll("%LOOM_BACKGROUND%", splashBackground).replaceAll("%LOOM_NAME%", name),
    configureServer(server) {
      server.middlewares.use("/manifest.webmanifest", (_, res) => {
        res.setHeader("Content-Type", "application/manifest+json");
        res.end(manifestSource);
      });
    },
    generateBundle() {
      this.emitFile({ type: "asset", fileName: "manifest.webmanifest", source: manifestSource });
    },
  }],
  clearScreen: false,
  server: {
    port: 1420,
    strictPort: true,
    host: host || false,
    hmr: host ? { protocol: "ws", host, port: 1421 } : undefined,
    proxy: {
      "/ws": { target, ws: true },
      "/api": { target },
    },
    watch: { ignored: ["**/app/**", "**/target/**", "**/sample-docs/**"] },
  },
  envPrefix: ["VITE_", "TAURI_ENV_"],
  // Relative URLs: the same build is served by the host at its root and by any static host
  // (Easy Connect's web app) under any path.
  base: "./",
  build: {
    target: "es2022",
    minify: process.env.TAURI_ENV_DEBUG ? false : "oxc",
    sourcemap: !!process.env.TAURI_ENV_DEBUG,
  },
};
});
