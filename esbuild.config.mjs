import esbuild from "esbuild";
import fs from "node:fs";
import ts from "typescript";
import process from "process";
import { builtinModules } from "node:module";
import { rustWatch } from "./scripts/build-rust.mjs";

const prod = process.argv[2] === "production";

const nodeExternals = Array.from(
  new Set([
    ...builtinModules,
    ...builtinModules.map((m) => `node:${m}`),
  ])
);

const context = await esbuild.context({
  entryPoints: ["src/main.ts"],
  // npm's prebuild produces the typed ABI before tsc. Direct commands
  // and watch mode compile it here instead.
  plugins: prod && process.env.npm_lifecycle_event === "build" ? [] : [rustWatch],
  footer: { js: "/*!\n" + fs.readFileSync(new URL("./rust/THIRD_PARTY_NOTICES.txt", import.meta.url), "utf8").replace(/\r\n/g,"\n") + "*/" },
  bundle: true,
  external: [
    "obsidian",
    "electron",
    "@codemirror/autocomplete",
    "@codemirror/collab",
    "@codemirror/commands",
    "@codemirror/language",
    "@codemirror/lint",
    "@codemirror/search",
    "@codemirror/state",
    "@codemirror/view",
    "@lezer/common",
    "@lezer/highlight",
    "@lezer/lr",
    ...nodeExternals,
  ],
  format: "cjs",
  target: "es2020",
  logLevel: "info",
  sourcemap: prod ? false : "inline",
  treeShaking: true,
  outfile: "main.js",
  write: !prod,
  loader: { ".png": "dataurl" },
  minify: prod,
});

if (prod) {
  const result = await context.rebuild();
  const file = result.outputFiles[0];
  const source = file.text;
  // esbuild's ASCII mode leaves RegExp literals as Unicode. A handful of
  // CJK code units can force a two-byte representation for the entire file,
  // including both embedded textures and Wasm. Never rewrite strings or
  // comments, and preserve the original /u and /v semantics.
  const tree = ts.createSourceFile("main.js", source, ts.ScriptTarget.Latest, false, ts.ScriptKind.JS);
  const chunks = [];
  let cursor = 0;
  function emitLiteral(node) {
    if (!ts.isRegularExpressionLiteral(node)) return ts.forEachChild(node, emitLiteral);
    if (!/[^\x00-\x7f]/.test(node.text)) return;
    const start = node.getStart(tree);
    chunks.push(source.slice(cursor, start), node.text.replace(/[^\x00-\x7f]/g,
      unit => "\\u" + unit.charCodeAt(0).toString(16).padStart(4, "0")));
    cursor = node.end;
  }
  emitLiteral(tree);
  chunks.push(source.slice(cursor));
  fs.writeFileSync(file.path, chunks.join(""));
  await context.dispose();
  esbuild.stop();
} else {
  await context.watch();
}
