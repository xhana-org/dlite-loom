// Signs the built UI's file list with the app's update key when the build has it. Without a signature
// the public site opens this UI only when the user says so.
import { execFileSync } from "node:child_process";
import { existsSync, readFileSync } from "node:fs";
import { signed } from "../services/webgate/bundleSignature.ts";

const { TAURI_SIGNING_PRIVATE_KEY: key, TAURI_SIGNING_PRIVATE_KEY_PASSWORD: password, ...env } = process.env;
if (key) {
  // The build takes the key's text or its file; the signer has a name for each.
  const named = existsSync(key) ? { TAURI_SIGNING_PRIVATE_KEY_PATH: key } : { TAURI_SIGNING_PRIVATE_KEY: key };
  execFileSync(process.execPath, ["node_modules/@tauri-apps/cli/tauri.js", "signer", "sign", "dist/bundle.json"], {
    stdio: ["inherit", "ignore", "inherit"], env: { ...env, ...named, TAURI_SIGNING_PRIVATE_KEY_PASSWORD: password ?? "" },
  });
  // A key that is not the pair of the app's public one signs nothing any installed app or phone would take.
  const { plugins } = JSON.parse(readFileSync("app/tauri.conf.json", "utf8"));
  if (!signed(readFileSync("dist/bundle.json"), readFileSync("dist/bundle.json.sig", "utf8"), plugins.updater.pubkey))
    throw Error("TAURI_SIGNING_PRIVATE_KEY is not the pair of plugins.updater.pubkey in app/tauri.conf.json");
  console.log("dist/bundle.json is signed");
} else console.log("dist/bundle.json is not signed (no TAURI_SIGNING_PRIVATE_KEY)");
