import { createHash } from "node:crypto";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { execFileSync } from "node:child_process";

const root = fileURLToPath(new URL("..", import.meta.url));
const dir = path.join(root, "rust");
const target = "wasm32-unknown-unknown";
const here = path.join(root, "generated", "pulse.ts");

export function compileRust() {
  const env = { ...process.env };
  // Keep developer and checkout paths out of panic locations in the public binary.
  const home = env.CARGO_HOME || path.join(env.USERPROFILE || env.HOME || ".", ".cargo");
  const flags = ["--remap-path-prefix=" + path.resolve(root) + "=/pulse", "--remap-path-prefix=" + path.resolve(home) + "=/cargo"];
  env.CARGO_ENCODED_RUSTFLAGS = [env.CARGO_ENCODED_RUSTFLAGS, ...flags].filter(Boolean).join("\x1f");
  execFileSync("cargo", ["build", "--release", "--locked", "--target", target], { cwd: dir, env, stdio: "inherit", windowsHide: true });
  const file = path.resolve(dir, env.CARGO_TARGET_DIR || "target", target, "release", "pulse_core.wasm");
  const bytes = fs.readFileSync(file);
  if (process.argv.includes("--verify") && (!matchesInputs() || !bytes.equals(releaseImage()))) {
    throw Error("Rebuilt Rust kernel differs from the release. See rust/README.md for the reference toolchain.");
  }
  writeBindings(bytes);
}

// npm run build also runs on hosts with only Node. Bundle the exact Rust
// release module when its entire source tree matches. Edited sources, tests
// and watch mode always build with Cargo.
const inputsHash = "43e8bfd0d47cbb321d1a97c3952f11a187e76b704ef5fa15caec62f784bea3d2";
const imageHash = "e180e653d693fd4ee17831fb195f1488da70522169aed3d7d3528a9c9dbb9ef2";
function matchesInputs() {
  const sources = fs.readdirSync(path.join(dir,"src")).filter(n => n.endsWith(".rs")).map(n => "src/" + n);
  const digest = createHash("sha256");
  for (const name of ["Cargo.toml", "Cargo.lock", ...sources].sort()) {
    const body = fs.readFileSync(path.join(dir,name), "utf8").replace(/\r\n/g,"\n");
    digest.update(name).update("\0").update(body).update("\0");
  }
  return digest.digest("hex") === inputsHash;
}
function releaseImage() {
  const bytes = fs.readFileSync(path.join(dir,"pulse_core.wasm"));
  if (createHash("sha256").update(bytes).digest("hex") !== imageHash) throw Error("Invalid Rust release image");
  return bytes;
}
function writeBindings(bytes) {
  const module = new WebAssembly.Module(bytes);
  if (WebAssembly.Module.imports(module).length) throw Error("The kernel must be self-contained");
  const { exports } = new WebAssembly.Instance(module);
  const symbols = WebAssembly.Module.exports(module).filter(e => e.kind === "function").map(e => e.name).sort();
  const body = "// Built from rust/src. No hand edits.\nexport const pulseWasm = \"" + bytes.toString("base64") + "\";\n" +
    "export interface Kernel {\n  memory: WebAssembly.Memory;\n" + symbols.map(k => {
      const params = Array.from({length: exports[k].length}, (_, i) => "arg" + i + ": number").join(", ");
      return "  " + k + "(" + params + "): number;\n";
    }).join("") + "}\n";
  fs.mkdirSync(path.dirname(here), { recursive: true });
  if (!fs.existsSync(here) || fs.readFileSync(here, "utf8") !== body) fs.writeFileSync(here, body, "utf8");
  process.stdout.write("pulse-core " + bytes.length + " bytes, " + symbols.length + " exports, 0 imports\n");
}

export const rustWatch = {
  name: "pulse-core",
  setup(build) {
    build.onStart(compileRust);
    build.onLoad({ filter: /[\\/]generated[\\/]pulse\.ts$/ }, () => ({
      loader: "ts", contents: fs.readFileSync(here, "utf8"),
      watchFiles: ["Cargo.toml", "Cargo.lock", ...fs.readdirSync(path.join(dir, "src")).filter(x => x.endsWith(".rs")).map(s => "src/" + s)].map(s => path.join(dir, s)),
      watchDirs: [path.join(dir, "src")]
    }));
  }
};

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  if (process.argv.includes("--release") && matchesInputs()) writeBindings(releaseImage());
  else compileRust();
}
