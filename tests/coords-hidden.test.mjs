import test from "node:test";
import assert from "node:assert/strict";
import esbuild from "esbuild";

async function load(entry) {
  const built = await esbuild.build({ entryPoints: [entry], bundle: true, loader: { ".png": "dataurl" }, write: false, format: "esm", platform: "node", logLevel: "silent" });
  return import("data:text/javascript;base64," + Buffer.from(built.outputFiles[0].text).toString("base64"));
}
const layout = await load("src/graphLayout.ts");

// hanger: scale 2, translate (100, 50)
const hanger = { toGlobal: (p) => ({ x: p.x * 2 + 100, y: p.y * 2 + 50 }) };
const rect = () => ({ left: 0, top: 0 });
const canvas = { getBoundingClientRect: rect, clientWidth: 800, width: 800 };
const hostEl = { getBoundingClientRect: rect, querySelector: () => canvas };

test("regression: hidden nodes use hanger.toGlobal, not the stale circle position", () => {
  const nodes = [
    { id: "seen.md", x: 10, y: 20, circle: { visible: true, getGlobalPosition: () => ({ x: 120, y: 90 }) } },
    // moved off-screen: Obsidian froze the circle at an old position
    { id: "gone.md", x: 300, y: 400, circle: { visible: false, getGlobalPosition: () => ({ x: 120, y: 90 }) } },
  ];
  const leaf = { view: { renderer: { nodes, hanger, px: { renderer: { resolution: 1 } } } } };
  const { coords, tier } = layout.readNativeNodeCoords(leaf, hostEl);
  assert.equal(tier, "hanger.toGlobal");
  assert.deepEqual(coords.get("seen.md"), { x: 120, y: 90 });
  assert.deepEqual(coords.get("gone.md"), { x: 700, y: 850 });
});

test("regression: without a hanger, circle.getGlobalPosition is still the fallback", () => {
  const nodes = [{ id: "a.md", circle: { getGlobalPosition: () => ({ x: 33, y: 44 }) } }];
  const leaf = { view: { renderer: { nodes, px: { renderer: { resolution: 1 } } } } };
  const { coords, tier } = layout.readNativeNodeCoords(leaf, hostEl);
  assert.equal(tier, "circle.getGlobalPosition");
  assert.deepEqual(coords.get("a.md"), { x: 33, y: 44 });
});
