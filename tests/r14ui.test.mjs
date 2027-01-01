import test from "node:test";
import assert from "node:assert/strict";
import path from "node:path";
import { build } from "esbuild";

const bundle = await build({
  entryPoints: ["src/dockPanel.ts"],
  bundle: true, write: false, platform: "node", format: "esm",
  alias: { obsidian: path.resolve("tests/fixtures/obsidian-stub.js") },
});
const { DockPanel } = await import("data:text/javascript;base64," + Buffer.from(bundle.outputFiles[0].text +
  "\n//# sourceURL=dock-shortcuts.mjs").toString("base64"));

test("R18 panel keeps graph fit and one health view, with no path to dispatch or start demo", () => {
  const calls = [];
  const panel = Object.assign(Object.create(DockPanel.prototype), {
    cb: {
      onFitTribes() { calls.push("fit") },
      onToggleRepair() { calls.push("health") },
      onToggleTest() { calls.push("demo") },
      onMonitor() { calls.push("monitor") }
    },
    setPanelOpen(value) { assert.equal(value, false); }
  });
  for (const key of ["fit","test","monitor","healthCenter"]) panel.handleOrbAction(key);
  assert.deepEqual(calls, ["fit","health"]);
});
