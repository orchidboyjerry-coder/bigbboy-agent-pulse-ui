# Pulse computation kernel

Users install the normal Obsidian desktop files `main.js`, `manifest.json` and `styles.css`. The JavaScript bundle contains the WebAssembly module and its third-party notices. No external Wasm download, native helper, background service, developer tool or new datastore is needed at run time.

## Rebuild the plugin

Run these commands in the repository root. The Windows reference build uses Rust 1.100.1 (MSVC host), Node 24.19.0, npm 11.17.0, TypeScript 5.9.3 and esbuild 0.25.12. Install the native Rust linker for the developer machine if running native unit tests.

```sh
rustup target add wasm32-unknown-unknown
npm ci --ignore-scripts
npm run build
npm run test:rust
npm test
npm run check-release
node scripts/check-v24.mjs
```

The Cargo and npm lockfiles fix the inputs. The build uses the active Rust toolchain. Use the reference toolchain and an unmodified environment for byte comparisons. Point `CHROME_PATH` at a Chromium executable when running the headless interaction and follow tests. Check the skip count. The first build needs access to the locked dependencies or an existing local cache.

## Integration

The npm prebuild hook runs Cargo in release mode with the lockfile, checks that the module has no imports and derives the TypeScript function arities from the compiled exports. The intermediate `generated/pulse.ts` is regenerated on demand. The watch build follows Rust source changes. Do not distribute `generated`, Cargo targets or npm dependencies.

Obsidian retains ownership of files, editors, UI objects, credentials, the official App Server channel, local storage, and all asynchronous I/O. Numerical and UTF-16 batches pass through reusable aligned buffers in `src/pulseKernel.ts`. Never hold a borrowed buffer across an await, callbacks into the host, another operation using the same buffer, or memory growth. Reacquire the view after any call that can grow memory. Persist per-leaf motion state in the leaf's own array.

For structured decisions the host sends only the fields needed for that operation. UTF-16 offsets always refer to the original JavaScript strings. The Rust parser works in UTF-8 internally for structured Markdown edits and converts edit boundaries explicitly. Native cryptographic and operating system APIs remain the authority for digests, file identity and signatures. A request timeout triggers history reconciliation without automatic resubmission.

The public host still provides the local Bot event API. Direct Codex turns go through official stdio. Existing optional monitors retain their previous activation policy. The Rust code does not log into an account, issue a model request, alter the vault or open a port by itself.
