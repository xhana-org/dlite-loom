import { fileURLToPath } from "node:url";
import { defineConfig } from "vite";
import { vanillaExtractPlugin } from "@vanilla-extract/vite-plugin";
import tauri from "../../app/tauri.conf.json" with { type: "json" };
import { pageIdentity } from "../shell/pageIdentity.ts";

// The public site, which Wrangler builds and deploys (wrangler.jsonc): the opener alone. The UI it
// opens is the desktop's own build (vite.config.ts at the root).

const here = (path: string) => fileURLToPath(new URL(path, import.meta.url));

export default defineConfig({
  root: here("."),
  publicDir: here("../../public"),
  base: "./",
  define: { __LOOM_UPDATE_KEY__: JSON.stringify(tauri.plugins.updater.pubkey) },
  plugins: [vanillaExtractPlugin(), pageIdentity(process.env.WORKERS_CI_BRANCH === "dev" ? "DliteLoom Dev" : "DliteLoom")],
  build: { target: "es2022", outDir: here("../../dist-site"), emptyOutDir: true },
});
