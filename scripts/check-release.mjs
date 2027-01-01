import fs from "node:fs";
import path from "node:path";
import { execSync } from "node:child_process";

const root = process.cwd();
const errors = [];

function fail(msg) {
  errors.push(msg);
}

// 1. Run TypeScript typecheck & production build
if (!process.argv.includes("--built")) try {
  // npm build runs the locked Rust build, then tsc, then the release bundle.
  execSync("npm run build", { stdio: "pipe" });
} catch (err) {
  fail("Build/typecheck failed: " + (err.stderr?.toString() || err.message));
}

// Match the embedded image to the one just built, including its ABI.
try {
  const loader = fs.readFileSync(path.join(root, "generated", "pulse.ts"), "utf8");
  const main = fs.readFileSync(path.join(root, "main.js"), "utf8");
  const encoded = loader.match(/pulseWasm = "([A-Za-z0-9+/=]+)"/)?.[1];
  if (!encoded || !main.includes(encoded)) fail("Missing the current pulse-core image");
  else {
    const wasm = new WebAssembly.Module(Buffer.from(encoded, "base64"));
    if (WebAssembly.Module.imports(wasm).length) fail("Unexpected Wasm import");
    const symbols = new Set(WebAssembly.Module.exports(wasm).map(e => e.name));
    for (const name of ["memory","compute","numbers","integers","beam_paths","galaxy_step","similar","toolbar_position","patrol","patrol_status","desktop_action","bot_action"])
      if (!symbols.has(name)) fail("Missing kernel export " + name);
  }
  const notices = fs.readFileSync(path.join(root,"rust","THIRD_PARTY_NOTICES.txt"),"utf8").replace(/\r\n/g,"\n");
  if (!main.includes(notices)) fail("Missing dependency notices");
} catch (err) { fail(String(err)); }

// 2. Verify manifest.json, package.json, versions.json alignment
const manifest = JSON.parse(fs.readFileSync(path.join(root, "manifest.json"), "utf8"));
const pkg = JSON.parse(fs.readFileSync(path.join(root, "package.json"), "utf8"));
const versions = JSON.parse(fs.readFileSync(path.join(root, "versions.json"), "utf8"));

if (manifest.author !== "BigBBoy") {
  fail(`manifest.json author must be 'BigBBoy', got '${manifest.author}'`);
}
const cargoVersion = fs.readFileSync(path.join(root,"rust","Cargo.toml"),"utf8").match(/^version\s*=\s*"([^"]+)"/m)?.[1];
if (cargoVersion !== manifest.version) fail("Rust package and plugin versions differ");
if (manifest.version !== pkg.version) {
  fail(`manifest.json (${manifest.version}) != package.json (${pkg.version})`);
}
if (!versions[manifest.version]) {
  fail(`versions.json missing entry for ${manifest.version}`);
}
if (/obsidian/i.test(manifest.description || "")) {
  fail("manifest.json description must not contain 'Obsidian'");
}

// 3. Scan src/*.ts and styles.css for marketplace red lines
const srcDir = path.join(root, "src");
const tsFiles = fs.readdirSync(srcDir).filter((f) => f.endsWith(".ts"));
for (const f of tsFiles) {
  const txt = fs.readFileSync(path.join(srcDir, f), "utf8");
  if (/\.innerHTML\b/.test(txt)) fail(`src/${f} contains innerHTML`);
  if (/\bconsole\.log\s*\(/.test(txt)) fail(`src/${f} contains console.log`);
}

const css = fs.readFileSync(path.join(root, "styles.css"), "utf8");
if (/!important/i.test(css)) fail("styles.css contains !important");

// 4. Only source-side debug artifacts are rejected. Candidate archives are isolated under dist-plugin/.
const forbidden = ["preview.html", "verify-chrome.mjs", "verify-preview.html", "shots", "assets/eyeball-concept.jpg"];
for (const item of forbidden) {
  if (fs.existsSync(path.join(root, item))) {
    fail(`Stray debug artifact still exists: ${item}`);
  }
}

// 5. Verify all 8 READMEs exist and mention the current plugin and version
const readmes = [
  "README.md",
  "README.en.md",
  "README.ja.md",
  "README.ko.md",
  "README.de.md",
  "README.fr.md",
  "README.es.md",
  "README.pt-BR.md",
];
for (const r of readmes) {
  const p = path.join(root, r);
  if (!fs.existsSync(p)) {
    fail(`Missing ${r}`);
    continue;
  }
  const content = fs.readFileSync(p, "utf8");
  if (!content.includes("BigBBoy") || !content.includes(manifest.version)) {
    fail(`${r} missing BigBBoy or the current version`);
  }
}

// 6. Verify src/i18n.ts is tracked in git (if .git exists)
if (fs.existsSync(path.join(root, ".git"))) {
  try {
    execSync("git ls-files --error-unmatch src/i18n.ts", { stdio: "pipe" });
  } catch {
    fail("src/i18n.ts is not tracked in git");
  }
}

if (errors.length > 0) {
  process.stderr.write("CHECK-RELEASE FAILED:\n- " + errors.join("\n- ") + "\n");
  process.exit(1);
}

process.stdout.write(
  `CHECK-RELEASE PASSED (v${manifest.version}, ${tsFiles.length} TS modules, ${css.split("\n").length} CSS lines, 0 violations)\n`
);
