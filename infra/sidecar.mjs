// Builds `xhana` and puts it where Tauri's `bundle.externalBin` ("binaries/xhana") looks for it:
// app/binaries/xhana-<host target triple>[.exe]. `--release` builds the release profile.
// The bundle installs it beside the app, which hands its folder to seated agents' PATH.
import { execFileSync } from "node:child_process";
import { copyFileSync, mkdirSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const root = join(dirname(fileURLToPath(import.meta.url)), "..");
const release = process.argv.includes("--release");
execFileSync("cargo", ["build", "-p", "xhana", ...(release ? ["--release"] : [])], { cwd: root, stdio: "inherit" });
const triple = /host: (\S+)/.exec(execFileSync("rustc", ["-vV"]).toString())?.[1];
if (!triple) throw new Error("rustc did not name its host target");
const exe = process.platform === "win32" ? ".exe" : "";
mkdirSync(join(root, "app", "binaries"), { recursive: true });
copyFileSync(join(root, "target", release ? "release" : "debug", `xhana${exe}`), join(root, "app", "binaries", `xhana-${triple}${exe}`));
