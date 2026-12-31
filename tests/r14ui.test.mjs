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

test("R14 direct monitor preserves focused bot, fit delegates only once, neither starts demo or dispatch", () => {
  let focus = null;
  const calls = [];
  const panel = Object.assign(Object.create(DockPanel.prototype), {
    cb: {
      getFocusedBotId: () => focus,
      onMonitor: id => calls.push(["monitor",id]),
      onFitTribes: () => calls.push(["fit"]),
    },
    setPanelOpen: open => calls.push(["panel",open]),
  });
  panel.handleOrbAction("fit");
  panel.handleOrbAction("monitor");
  focus = "QA";
  panel.handleOrbAction("monitor");
  assert.deepEqual(calls, [
    ["fit"], ["panel",false], ["monitor",undefined], ["panel",false], ["monitor","QA"],
  ]);
});

test("R14 health shortcut synchronizes markers and inspection without mutating a note", () => {
  for (const preEnabled of [true,false]) for (const hostClears of [true,false]) {
    const settings = {showHealthAudit:preEnabled};
    let inspecting = false, toggles = 0;
    const panel = Object.assign(Object.create(DockPanel.prototype), {
      cb: {
        getSettings: () => settings,
        isRepairModeOpen: () => inspecting,
        onToggleOverlayFlag: key => {
          assert.equal(key,"showHealthAudit");
          toggles++;
          settings[key] = !settings[key];
        },
        onToggleRepair: () => { inspecting = !inspecting; if (!inspecting && hostClears) settings.showHealthAudit = false; },
      },
    });
    panel.handleOrbAction("healthCenter");
    assert.equal(inspecting,true);
    assert.equal(settings.showHealthAudit,true);
    assert.equal(toggles,preEnabled?0:1);
    panel.handleOrbAction("healthCenter");
    assert.equal(inspecting,false);
    assert.equal(settings.showHealthAudit,false);
  }
});
