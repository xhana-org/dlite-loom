// Signs the built UI's file list with the app's update key when the build has it. Without a signature
// the public site opens this UI only when the user says so.
import { execFileSync } from "node:child_process";
import { existsSync } from "node:fs";

const { TAURI_SIGNING_PRIVATE_KEY: key, TAURI_SIGNING_PRIVATE_KEY_PASSWORD: password, ...env } = process.env;
if (key) {
  // The build takes the key's text or its file; the signer has a name for each.
  const named = existsSync(key) ? { TAURI_SIGNING_PRIVATE_KEY_PATH: key } : { TAURI_SIGNING_PRIVATE_KEY: key };
  execFileSync(process.execPath, ["node_modules/@tauri-apps/cli/tauri.js", "signer", "sign", "dist/bundle.json"], {
    stdio: ["inherit", "ignore", "inherit"], env: { ...env, ...named, TAURI_SIGNING_PRIVATE_KEY_PASSWORD: password ?? "" },
  });
  console.log("dist/bundle.json is signed");
} else console.log("dist/bundle.json is not signed (no TAURI_SIGNING_PRIVATE_KEY)");
