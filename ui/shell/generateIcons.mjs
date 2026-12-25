import { execFile } from "node:child_process";
import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { promisify } from "node:util";
import sharp from "sharp";

// The only hand-edited images. Everything this script writes is generated from them.
const logoTransparent = "app/icons/logo-source/logo-transparent.png";
const logoBackground = "app/icons/logo-source/logo-background.png";
const logoHeader = "app/icons/logo-source/logo-header.png";

// Tauri emits ICNS records in arbitrary order. Compare their contents to avoid needless rewrites.
function comparable(path, bytes) {
  if (!path.endsWith(".icns")) return bytes;
  const records = [];
  for (let offset = 8; offset < bytes.length;) {
    const size = bytes.readUInt32BE(offset + 4);
    if (size < 8 || offset + size > bytes.length) return bytes;
    records.push(bytes.subarray(offset, offset + size));
    offset += size;
  }
  return Buffer.concat(records.sort(Buffer.compare));
}

function save(path, data) {
  if (existsSync(path) && comparable(path, readFileSync(path)).equals(comparable(path, data))) return;
  writeFileSync(path, data);
}

// Desktop systems show the icon as is, so the rounded outline is cut here.
async function desktopIcons(name, { margin, radius, files }) {
  const out = "target/loom-icons/" + name;
  mkdirSync(out, { recursive: true });
  const size = 1024 - margin * 2;
  const outline = Buffer.from(`<svg width="${size}" height="${size}"><rect width="${size}" height="${size}" rx="${radius}"/></svg>`);
  const rounded = await sharp(logoBackground)
    .resize(size, size, { kernel: sharp.kernel.lanczos3 })
    .ensureAlpha()
    .composite([{ input: outline, blend: "dest-in" }])
    .png().toBuffer();
  const source = out + "/rounded-source.png";
  await sharp(rounded)
    .extend({ top: margin, bottom: margin, left: margin, right: margin, background: { r: 0, g: 0, b: 0, alpha: 0 } })
    .png().toFile(source);
  await promisify(execFile)(process.execPath, ["node_modules/@tauri-apps/cli/tauri.js", "icon", source, "-o", out]);
  for (const file of files) save("app/icons/" + file, readFileSync(out + "/" + file));
}

if (process.argv.includes("--desktop")) {
  await Promise.all([
    desktopIcons("windows-linux", { margin: 0, radius: 224, files: ["32x32.png", "128x128.png", "128x128@2x.png", "icon.ico"] }),
    // macOS icons leave a transparent margin around the outline.
    desktopIcons("macos", { margin: 100, radius: 185, files: ["icon.icns"] }),
  ]);
}

mkdirSync("public/icons", { recursive: true });
// The splash logo, macOS tray, browser tabs, notification badges, and PWA splash (`any` icons) sit on a surface supplied by the system.
for (const [path, size] of [
  ["ui/shared/dlite-loom.png", 256],
  ["public/icons/loom-favicon.png", 32],
  ["public/icons/loom-badge.png", 96],
  ["public/icons/loom-192.png", 192],
  ["public/icons/loom-512.png", 512],
]) {
  const pixels = await sharp(logoTransparent)
    .resize(size, size, { kernel: sharp.kernel.lanczos3 })
    .png().toBuffer();
  save(path, pixels);
}

// The window header has its own image, which may be wider than it is tall.
save("ui/shared/dlite-loom-header.png", await sharp(logoHeader)
  .resize({ height: 256, kernel: sharp.kernel.lanczos3 })
  .png().toBuffer());

// Home-screen launcher icons need an opaque backdrop.
for (const [name, size, padding] of [
  ["apple-touch-180", 180, 0],
  ["maskable-512", 512, 48],
]) {
  const background = "#000000";
  const pixels = await sharp(logoBackground)
    .flatten({ background })
    .resize(size - padding * 2, size - padding * 2, { kernel: sharp.kernel.lanczos3, fit: "contain", background })
    .extend({ top: padding, bottom: padding, left: padding, right: padding, background })
    .png().toBuffer();
  save("public/icons/loom-" + name + ".png", pixels);
}
