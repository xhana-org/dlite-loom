import { defineConfig } from "vite";
import solid from "@solidjs/vite-plugin";
import { vanillaExtractPlugin } from "@vanilla-extract/vite-plugin";

import manifest from "./ui/shell/manifest.json" with { type: "json" };
import { startupBackground } from "./ui/shared/tokens/startup.ts";

const manifestSource = JSON.stringify({
  ...manifest, background_color: startupBackground, theme_color: startupBackground,
});

const host = process.env.TAURI_DEV_HOST;
/** The host (app/host) the dev page talks to. The Host header is kept so the host sees a loopback page. */
const target = `http://127.0.0.1:${process.env.LOOM_HOST_PORT || 47831}`;

export default defineConfig({
  plugins: [solid(), vanillaExtractPlugin(), {
    name: "loom-app-colors",
    transformIndexHtml: html => html.replace("%LOOM_BACKGROUND%", startupBackground),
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
});
