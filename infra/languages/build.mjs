// Builds the language adapters the app ships from the grammars pinned in pins.json:
//   adapters/<name>/language.toml, grammar.wasm.zst, highlights.scm, tags.scm, locals.scm, imports.scm, LICENSE
// Each grammar is fetched at its pinned commit and built with the pinned tree-sitter CLI, which brings its own clang.
// Queries a grammar takes from another (TypeScript from JavaScript, C++ from C) are joined here, in the order the
// grammar's tree-sitter.json lists them. Queries of our own in queries/<name>/ (imports.scm, which no grammar has)
// are added, after the grammar's own of the same name.
//
// node infra/languages/build.mjs [name ...]     (no names: all)

import { execFileSync } from "node:child_process";
import { existsSync, mkdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { constants, zstdCompressSync } from "node:zlib";

const here = dirname(fileURLToPath(import.meta.url));
const cache = join(here, ".cache");
const out = join(here, "adapters");
const ours = join(here, "queries");
const pins = JSON.parse(readFileSync(join(here, "pins.json"), "utf8"));
const wanted = process.argv.slice(2);

const run = (cmd, args, cwd) => execFileSync(cmd, args, { cwd, stdio: ["ignore", "pipe", "inherit"] });

/** The pinned CLI's entry, installed once under .cache; run with this node. */
function cli() {
  const dir = join(cache, "cli", pins.cli);
  const entry = join(dir, "node_modules", "tree-sitter-cli", "cli.js");
  if (!existsSync(entry)) {
    mkdirSync(dir, { recursive: true });
    // npm's own script, by this node: no shell between.
    const npm = ["node_modules", "../lib/node_modules"].map(at => join(dirname(process.execPath), at, "npm", "bin", "npm-cli.js")).find(existsSync);
    if (!npm) throw new Error("npm is not beside this node");
    run(process.execPath, [npm, "install", "--prefix", dir, "--no-audit", "--no-fund", `tree-sitter-cli@${pins.cli}`], dir);
  }
  return entry;
}

/** The repository at the pinned commit (a tag or a commit hash). */
function source(pin) {
  const dir = join(cache, "src", `${pin.repo.replace("/", "-")}@${pin.ref}`);
  if (!existsSync(join(dir, ".git"))) {
    mkdirSync(dir, { recursive: true });
    run("git", ["init", "-q"], dir);
    run("git", ["fetch", "-q", "--depth", "1", `https://github.com/${pin.repo}`, pin.ref], dir);
    run("git", ["checkout", "-q", "FETCH_HEAD"], dir);
  }
  return dir;
}

/** The grammar's entry in tree-sitter.json, when it has one. */
function grammarInfo(root, pin) {
  const file = join(root, "tree-sitter.json");
  if (!existsSync(file)) return null;
  const grammars = JSON.parse(readFileSync(file, "utf8")).grammars ?? [];
  return grammars.find(g => (g.path ?? ".") === (pin.dir ?? ".")) ?? (grammars.length === 1 ? grammars[0] : null);
}

/** One query kind's files, joined; `node_modules/tree-sitter-<x>/...` is read from the pinned grammar `tree-sitter-<x>`. */
function query(root, pin, info, kind) {
  const listed = pin[kind] ?? info?.[kind];
  const paths = listed === undefined ? [`queries/${kind}.scm`] : [listed].flat();
  const parts = [];
  for (const path of paths) {
    const borrowed = path.match(/^node_modules\/(tree-sitter-[^/]+)\/(.+)$/);
    let file;
    if (borrowed) {
      const other = pins.languages.find(p => p.repo.endsWith("/" + borrowed[1]));
      if (!other) throw new Error(`${pin.name}: ${path} is from a grammar that is not pinned`);
      file = join(source(other), borrowed[2]);
    } else {
      file = [join(root, path), join(root, pin.dir ?? ".", path)].find(existsSync);
    }
    if (!file || !existsSync(file)) {
      if (listed === undefined) continue;
      throw new Error(`${pin.name}: ${path} is missing`);
    }
    parts.push(`; ${borrowed ? borrowed[1] + "/" + borrowed[2] : path}\n${readFileSync(file, "utf8").trimEnd()}\n`);
  }
  return parts.join("\n");
}

/** Text as the repository keeps it: LF line ends. */
const lf = text => text.replace(/\r\n?/g, "\n");

const toml = value => Array.isArray(value) ? `[${value.map(toml).join(", ")}]` : JSON.stringify(value);

const sizes = [];
const entry = cli();
for (const pin of pins.languages) {
  if (wanted.length && !wanted.includes(pin.name)) continue;
  const root = source(pin);
  const info = grammarInfo(root, pin);
  // Built once per pinned commit.
  const wasm = join(cache, "wasm", `${pin.name}@${pin.ref}.wasm`);
  mkdirSync(dirname(wasm), { recursive: true });
  if (!existsSync(wasm)) run(process.execPath, [entry, "build", "--wasm", "-o", wasm], join(root, pin.dir ?? "."));
  const bytes = readFileSync(wasm);
  const exports = WebAssembly.Module.exports(new WebAssembly.Module(bytes)).map(e => e.name);
  if (!exports.includes(`tree_sitter_${pin.symbol}`)) throw new Error(`${pin.name}: no tree_sitter_${pin.symbol} in the grammar`);

  const dir = join(out, pin.name);
  rmSync(dir, { recursive: true, force: true });
  mkdirSync(dir, { recursive: true });
  const packed = zstdCompressSync(bytes, { params: { [constants.ZSTD_c_compressionLevel]: 19 } });
  writeFileSync(join(dir, "grammar.wasm.zst"), packed);
  for (const kind of ["highlights", "tags", "locals", "imports"]) {
    const own = join(ours, pin.name, `${kind}.scm`);
    const parts = [kind === "imports" ? "" : query(root, pin, info, kind), existsSync(own) ? `; ${pin.name}/${kind}.scm (ours)\n${readFileSync(own, "utf8").trimEnd()}\n` : ""];
    const text = parts.filter(Boolean).join("\n");
    if (text) writeFileSync(join(dir, `${kind}.scm`), lf(text));
  }
  const license = ["LICENSE", "LICENSE.md", "LICENSE.txt", "COPYING"].map(name => join(root, name)).find(existsSync);
  if (license) writeFileSync(join(dir, "LICENSE"), lf(readFileSync(license, "utf8")));
  writeFileSync(join(dir, "language.toml"), [
    `# ${pin.repo} @ ${pin.ref}${pin.dir ? " (" + pin.dir + ")" : ""}`,
    `name = ${toml(pin.name)}`,
    `symbol_name = ${toml(pin.symbol)}`,
    `grammar = "grammar.wasm.zst"`,
    `aliases = ${toml(pin.aliases ?? [])}`,
    `extensions = ${toml(pin.extensions ?? [])}`,
    `files = ${toml(pin.files ?? [])}`,
    ...pin.index_names ? [`index_names = ${toml(pin.index_names)}`] : [],
    ...pin.family ? [`family = ${toml(pin.family)}`] : [],
    "",
  ].join("\n"));
  sizes.push([pin.name, bytes.length, packed.length]);
  console.log(`${pin.name.padEnd(11)} ${(bytes.length / 1024).toFixed(0).padStart(6)} KB -> ${(packed.length / 1024).toFixed(0).padStart(5)} KB`);
}
const [raw, zst] = sizes.reduce(([a, b], [, r, z]) => [a + r, b + z], [0, 0]);
console.log(`${"total".padEnd(11)} ${(raw / 1024 / 1024).toFixed(1).padStart(6)} MB -> ${(zst / 1024 / 1024).toFixed(1).padStart(5)} MB`);
