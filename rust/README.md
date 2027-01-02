# Pulse computation kernel

Users install the normal Obsidian desktop files `main.js`, `manifest.json` and `styles.css`. The JavaScript bundle contains the WebAssembly module and its third-party notices. The same kernel handles bounded local operation metadata, path resolution, evidence reconciliation and replay statistics. Optional hooks use an already available Node.js runtime and a local copy of that kernel. The journal stays in local IndexedDB. No external Wasm download or resident helper is required.

## Rebuild the plugin

Run these commands in the repository root. The 0.20.5 reference build uses Windows x86_64, Rust 1.100.1, Node 24.19.0, npm 11.17.0, TypeScript 5.9.3 and esbuild 0.25.12. Install the native Rust linker for the developer machine if running native unit tests.

```sh
rustup toolchain install 1.100.1 --profile minimal --target wasm32-unknown-unknown
export RUSTUP_TOOLCHAIN=1.100.1
npm ci --ignore-scripts
node scripts/build-rust.mjs --verify
npm run build
npm run test:rust
npm test
npm run check-release
node scripts/check-v24.mjs
```

The Cargo and npm lockfiles fix the inputs. The build uses the active Rust toolchain. Use the reference toolchain and an unmodified environment for byte comparisons. Point `CHROME_PATH` at a Chromium executable when running the headless interaction and follow tests. Check the skip count. The first build needs access to the locked dependencies or an existing local cache.

## Integration

For Node-only builds run `npm ci --ignore-scripts` and `npm run build`. The release includes `rust/pulse_core.wasm` compiled from the Rust source in this repository with the Cargo lockfile. Its SHA-256 is `be6ef4883d69e4eff62852c5648d26c5dc41dcc409f1fa0192244097a0ceef57`. The prebuild hook checks both the module digest and the Rust input digest before embedding it. It checks for zero imports and derives TypeScript signatures from the module exports.

To independently reproduce the module use the commands above. The verification step compiles all Rust sources and compares every byte with the distributed module. When the Rust sources change, the build uses Cargo automatically. Tests and development builds always use Cargo. The intermediate `generated/pulse.ts` is regenerated on demand. The watch build follows Rust source changes. Do not distribute `generated`, Cargo targets or npm dependencies.

Obsidian retains ownership of files, editors, UI objects, local storage, and all asynchronous I/O. Numerical and UTF-16 batches pass through reusable aligned buffers in `src/pulseKernel.ts`. Never hold a borrowed buffer across an await, callbacks into the host, another operation using the same buffer, or memory growth. Reacquire the view after any call that can grow memory. Persist per-leaf motion state in the leaf's own array.

For structured decisions the host sends only the fields needed for that operation. UTF-16 offsets always refer to the original JavaScript strings. The Rust parser works in UTF-8 internally for structured Markdown edits and converts edit boundaries explicitly. Native cryptographic and operating system APIs remain the authority for digests, file identity and signatures.

The host provides the optional loopback reporting API and consumes coding-tool observations. Activity records are metadata. The plugin does not dispatch tasks. The Rust code does not log into an account, issue a model request, alter the vault or open a port by itself.
