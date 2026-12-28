import type { Plugin } from "vite";
import manifest from "./manifest.json" with { type: "json" };
import { splashBackground } from "../shared/tokens/startup.ts";

/** Gives a page the app's name, colors and web manifest: the UI's (index.html) and the opener's. */
export function pageIdentity(name: string): Plugin {
  const source = JSON.stringify({
    ...manifest, name, short_name: name, background_color: splashBackground, theme_color: splashBackground,
  });
  return {
    name: "loom-page-identity",
    transformIndexHtml: html => html.replaceAll("%LOOM_BACKGROUND%", splashBackground).replaceAll("%LOOM_NAME%", name),
    configureServer(server) {
      server.middlewares.use("/manifest.webmanifest", (_, res) => {
        res.setHeader("Content-Type", "application/manifest+json");
        res.end(source);
      });
    },
    generateBundle() {
      this.emitFile({ type: "asset", fileName: "manifest.webmanifest", source });
    },
  };
}
