import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import esbuild from "esbuild";

async function load(entry) {
  const built = await esbuild.build({ entryPoints: [entry], bundle: true, loader: { ".png": "dataurl" }, write: false, format: "esm", platform: "node", logLevel: "silent" });
  return import("data:text/javascript;base64," + Buffer.from(built.outputFiles[0].text).toString("base64"));
}
const mod = await load("src/gargantuaCore.ts");
const layout = await load("src/graphLayout.ts");

const norm = (f, x, y) => {
  const c = Math.cos(mod.GARGANTUA_TILT), s = Math.sin(mod.GARGANTUA_TILT);
  const ox = x - f.x, oy = y - f.y;
  return Math.hypot((ox * c + oy * s) / f.rx, (-ox * s + oy * c) / f.ry);
};

test("core anchor is a fixed world coordinate", () => {
  assert.deepEqual({ ...mod.GARGANTUA_WORLD_ANCHOR }, { x: 0, y: 0 });
  assert.ok(Object.isFrozen(mod.GARGANTUA_WORLD_ANCHOR));
});

test("world-anchored layout centers on projected point and scales 1:1 with zoom", () => {
  const g = new mod.GargantuaRenderer();
  const a = g.layoutAt(1200, 800, 300, 250, 1);
  const b = g.layoutAt(1200, 800, 300, 250, 2);
  const c = g.layoutAt(1200, 800, 300, 250, 0.1);
  assert.equal(a.cx, 300); assert.equal(a.cy, 250);
  assert.ok(Math.abs(b.w - a.w * 2) < 1e-9);
  assert.ok(Math.abs(c.w - a.w * 0.1) < 1e-9);
});

test("hit test uses live screen center and scaled radius", () => {
  assert.equal(mod.hitTestCore(310, 250, 300, 250, 20), true);
  assert.equal(mod.hitTestCore(330, 250, 300, 250, 20), false);
  assert.equal(mod.hitTestCore(300, 250, 300, 250, 0), false);
});

test("repulsion field clears the core and fades out smoothly", () => {
  const f = mod.makeCoreField(400);
  let prev = 0;
  for (let r = 0; r < f.rx * 3; r += 5) {
    const x = r * Math.cos(0.7), y = r * Math.sin(0.7);
    const o = mod.coreRepulsionOffset(f, x, y, 0.3);
    const d = norm(f, x + o.dx, y + o.dy);
    assert.ok(d >= 1 - 1e-9, `node at ${r} stays outside clearance`);
    assert.ok(d >= prev - 1e-9, "order preserved");
    prev = d;
  }
  assert.deepEqual(mod.coreRepulsionOffset(f, f.rx * 3, 0), { dx: 0, dy: 0 });
});

test("repulsion survives worker overwrites, follows drag, and restores on reset", async () => {
  const f = mod.makeCoreField(400);
  const nodes = [{ id: "a", x: 40, y: 10, fx: null, fy: null }, { id: "b", x: 3000, y: 0, fx: null, fy: null }];
  class R { updateZoom() {} changed() {} }
  const r = new R();
  r.nodes = nodes; r.scale = 1;
  const leaf = { view: { renderer: r } };
  const fl = new layout.NativeNodeAmbientFloat();
  fl.setRepulsion((x, y, s) => mod.coreRepulsionOffset(f, x, y, s));
  fl.step(leaf, 100, true);
  for (let i = 0; i < 40; i++) { await new Promise((res) => setTimeout(res, 50)); r.updateZoom(); }
  assert.ok(norm(f, nodes[0].x, nodes[0].y) > 0.99);
  assert.equal(nodes[1].x, 3000);
  nodes[0].x = 40; nodes[0].y = 10; // worker overwrite
  r.updateZoom();
  assert.ok(norm(f, nodes[0].x, nodes[0].y) > 0.99);
  nodes[0].fx = 5; nodes[0].fy = 5;
  r.updateZoom();
  assert.equal(nodes[0].x, 5);
  nodes[0].fx = null; nodes[0].fy = null; nodes[0].x = 40; nodes[0].y = 10;
  r.updateZoom();
  fl.reset(leaf);
  assert.equal(nodes[0].x, 40);
  assert.equal(Object.prototype.hasOwnProperty.call(r, "updateZoom"), false);
});

test("overlay anchors the core in world space (no viewport shiftLeft) and wires click/hover", () => {
  const src = fs.readFileSync("src/nativeGraphOverlay.ts", "utf8");
  assert.ok(src.includes("this.graphWorldToScreen(anchor)"));
  assert.ok(!src.includes("drawerWidth() * 0.5"));
  assert.ok(src.includes("this.gargantuaHitAt(x, y)"));
  assert.ok(src.includes("this.openHealthResults()") && !src.includes("this.warRoom?.toggle()"));
  assert.ok(src.includes("this.nodeFloat.setRepulsion("));
});
