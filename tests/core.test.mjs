import test from "node:test";
import assert from "node:assert/strict";
import esbuild from "esbuild";
import path from "node:path";

const root = "/workspace/obsidian-agent-constellation";

const obsidianStubPlugin = {
  name: "obsidian-stub",
  setup(build) {
    build.onResolve({ filter: /^obsidian$/ }, () => ({
      path: "obsidian",
      namespace: "obsidian-stub",
    }));
    build.onLoad({ filter: /.*/, namespace: "obsidian-stub" }, () => ({
      contents: "export class TFile {}\nexport class Notice {}\nexport class Menu {}\n",
      loader: "js",
    }));
  },
};

async function loadTsModule(relPath) {
  const res = await esbuild.build({
    entryPoints: [path.join(root, relPath)],
    bundle: true,
    write: false,
    format: "esm",
    platform: "node",
    plugins: [obsidianStubPlugin],
    external: ["http", "fs", "path", "url"],
  });
  const code = res.outputFiles[0].text;
  const dataUrl = "data:text/javascript;base64," + Buffer.from(code, "utf8").toString("base64");
  return import(dataUrl);
}

test("getUnifiedVisualStyle returns solid/dashed/alert single-source styles", async () => {
  const { getUnifiedVisualStyle } = await loadTsModule("src/types.ts");
  const wr = getUnifiedVisualStyle("writing", "write");
  assert.equal(wr.dashed, false);
  assert.equal(wr.particleDir, "out");
  assert.equal(wr.color, "#059669");

  const rd = getUnifiedVisualStyle("reading", "read");
  assert.equal(rd.dashed, false);
  assert.equal(rd.particleDir, "in");
  assert.equal(rd.color, "#0284c7");

  const th = getUnifiedVisualStyle("thinking", "read");
  assert.equal(th.dashed, true);
  assert.equal(th.particleDir, "pulse");

  const err = getUnifiedVisualStyle("error", "write");
  assert.equal(err.color, "#dc2626");
  assert.equal(err.particleDir, "alert");
});

test("detectSecretRisk whitelists SHA-256 hashes, UUIDs, and fenced code blocks while catching real secrets", async () => {
  const { detectSecretRisk } = await loadTsModule("src/nodeTelemetry.ts");
  const safeNote = [
    "SHA-256: bad71b816c9c0d3c6869014cd345930754285bad8b27392bd5ce5a04dac01ea7",
    "UUID: 84752bc9-dccf-41a5-82a6-6330e0faf733",
    "```bash",
    "export API_KEY=sk-proj-1234567890abcdef1234567890abcdef",
    "```",
  ].join("\n");
  assert.equal(detectSecretRisk(safeNote), false);

  const realSecretNote = "Production key: sk-proj-ABCDEFGHIJKLMNOPQRSTUVWXYZ1234567890";
  assert.equal(detectSecretRisk(realSecretNote), true);
});

test("localDateIso formats local calendar YYYY-MM-DD cleanly", async () => {
  const { localDateIso } = await loadTsModule("src/nodeTelemetry.ts");
  const iso = localDateIso(new Date(2026, 11, 25, 0, 5, 0));
  assert.equal(iso, "2026-12-25");
});

test("getExtStrings returns distinct localized strings for all 8 supported languages", async () => {
  const { getExtStrings } = await loadTsModule("src/i18n.ts");
  const langs = ["zh", "en", "ja", "ko", "de", "fr", "es", "pt"];
  for (const lang of langs) {
    const ext = getExtStrings(lang);
    assert.ok(ext.auditShort.length > 0, `empty auditShort for ${lang}`);
    assert.ok(ext.ctxReport.length > 0, `empty ctxReport for ${lang}`);
  }
  assert.notEqual(getExtStrings("zh").auditShort, getExtStrings("en").auditShort);
  assert.notEqual(getExtStrings("ja").auditShort, getExtStrings("de").auditShort);
});
