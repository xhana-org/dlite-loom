import { existsSync, mkdirSync, readFileSync, readdirSync, writeFileSync } from "node:fs";
import sharp from "sharp";

const logo = "app/icons/logo.png";
const desktop = "target/loom-icons";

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

// Tauri also produces native mobile bundles. Only ship desktop files here.
if (process.argv.includes("--desktop")) {
  for (const file of readdirSync(desktop, { withFileTypes: true })) {
    if (file.isFile() && /\.(png|ico|icns)$/.test(file.name) && !["logo.png", "icon_transparent.png"].includes(file.name)) save("app/icons/" + file.name, readFileSync(desktop + "/" + file.name));
  }
}

mkdirSync("public/icons", { recursive: true });
// Browser tabs, notification badges, and PWA splash (`any` icons) sit on a surface supplied by the system.
for (const [name, size] of [["favicon", 32], ["badge", 96], ["192", 192], ["512", 512]]) {
  const pixels = await sharp("app/icons/icon_transparent.png")
    .resize(size, size, { kernel: sharp.kernel.lanczos3 })
    .png().toBuffer();
  save("public/icons/loom-" + name + ".png", pixels);
}

// Home-screen launcher icons need an opaque backdrop.
for (const [name, size, padding] of [
  ["apple-touch-180", 180, 0],
  ["maskable-512", 512, 48],
]) {
  const background = "#000000";
  const pixels = await sharp(logo)
    .flatten({ background })
    .resize(size - padding * 2, size - padding * 2, { kernel: sharp.kernel.lanczos3, fit: "contain", background })
    .extend({ top: padding, bottom: padding, left: padding, right: padding, background })
    .png().toBuffer();
  save("public/icons/loom-" + name + ".png", pixels);
}
