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

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) compileRust();
