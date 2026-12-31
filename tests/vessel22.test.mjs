import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import esbuild from "esbuild";

import { fileURLToPath } from "node:url";
const root = fileURLToPath(new URL("..", import.meta.url));

async function load(entry) {
  const res = await esbuild.build({
    entryPoints: [path.join(root, entry)],
    bundle: true, loader: { ".png": "dataurl" }, write: false, format: "esm", platform: "node", logLevel: "silent",
  });
  return import("data:text/javascript;base64," + Buffer.from(res.outputFiles[0].text, "utf8").toString("base64"));
}

function mockCtx() {
  const noop = () => {};
  const grad = { addColorStop: noop };
  return new Proxy({}, {
    get(t, k) {
      if (k === "createRadialGradient" || k === "createLinearGradient") return () => grad;
      if (k === "measureText") return () => ({ width: 10 });
      if (k === "getTransform") return () => ({ a: 1, b: 0, c: 0, d: 1, e: 0, f: 0 });
      if (k in t) return t[k];
      return noop;
    },
    set(t, k, v) { t[k] = v; return true; },
  });
}

const coords = new Map([
  ["a.md", { x: 520, y: 300 }],
  ["b.md", { x: 200, y: 520 }],
  ["c.md", { x: 760, y: 560 }],
]);

function harness(J) {
  const j = new J.CodexJellyfishRenderer();
  const ctx = mockCtx();
  let perf = 1000;
  const frame = (dt = 16) => {
    perf += dt;
    const ok = j.step({ perfNow: perf, nowMs: Date.now(), isDarkTheme: true, width: 1000, height: 800, coords, graphScale: 1 });
    if (ok) j.draw(ctx);
    return perf;
  };
  const run = (ms) => { for (let t = 0; t < ms; t += 16) frame(); };
  return { j, frame, run, now: () => perf };
}

const drawn = (j) => [...j.vesselDrawn.entries()].map(([id, d]) => ({ id, ...d }));
const retracting = (j) => j.retracting.filter((r) => r.style);

test("22: read/write -> thinking retracts the drawn vessel; thinking -> read/write extends again from the root", async () => {
  const J = await load("src/codexJellyfish.ts");
  const h = harness(J);
  h.j.ingestSignal({ state: "writing", targets: [{ query: "a.md", mode: "write" }], ttlMs: 60000 });
  h.run(1500);
  const before = drawn(h.j);
  assert.equal(before.length, 1, "write vessel drawn");
  assert.ok(before[0].reach > 0.99, "write vessel fully extended");

  h.j.ingestSignal({ state: "thinking", targets: [{ query: "a.md", mode: "read", dashed: true }], ttlMs: 60000 });
  h.frame();
  assert.equal(drawn(h.j).length, 0, "no vessel while thinking");
  const rt = retracting(h.j);
  assert.equal(rt.length, 1, "the write vessel starts retracting instead of vanishing");
  assert.equal(rt[0].style, "write");
  assert.equal(rt[0].seed, before[0].seed, "retract keeps the extend seed (curve does not flip)");
  assert.equal(rt[0].widthK, before[0].widthK, "retract keeps the extend width");
  h.run(120);
  const mid = retracting(h.j)[0];
  assert.ok(mid, "still retracting at 120ms");
  h.run(400);
  assert.equal(retracting(h.j).length, 0, "retraction finished");
  assert.equal(h.j.vesselDrawn.has("a.md"), false, "stored style cleared after retract");

  h.j.ingestSignal({ state: "reading", targets: [{ query: "a.md", mode: "read" }], ttlMs: 60000 });
  h.frame();
  h.frame();
  const back = drawn(h.j);
  assert.equal(back.length, 1, "read vessel drawn again");
  assert.ok(back[0].reach < 0.6, "re-extends from the root, reach=" + back[0].reach);
  h.run(400);
  assert.ok(drawn(h.j)[0].reach > 0.99, "fully extended afterwards");
});

test("22: a target that never drew a vessel (thinking / error) does not sprout one when it disappears", async () => {
  const J = await load("src/codexJellyfish.ts");
  for (const sig of [
    { state: "thinking", targets: [{ query: "b.md", mode: "read", dashed: true }], ttlMs: 60000 },
    { state: "error", targets: [{ query: "b.md", mode: "error" }], ttlMs: 60000 },
  ]) {
    const h = harness(J);
    h.j.ingestSignal(sig);
    h.run(1200);
    assert.equal(drawn(h.j).length, 0, sig.state + " draws no vessel");
    h.j.targets.clear();
    let saw = 0;
    for (let i = 0; i < 80; i++) { h.frame(); saw += retracting(h.j).length; }
    assert.equal(saw, 0, sig.state + " target leaving must not create a retracting vessel");
  }
});

test("22: patrol retract keeps drawing until the last vessel has retracted", async () => {
  const V = await load("src/livingVessel.ts");
  const n = 4;
  // reverse order: vessel n-1 retracts first, vessel 0 last
  const tFirstDone = V.VESSEL_RETRACT_MS + 1;
  assert.equal(V.vesselGroupReach(n - 1, n, 0, tFirstDone).reach, 0, "first vessel finished");
  assert.ok(V.vesselGroupReach(0, n, 0, tFirstDone).reach > 0, "last vessel still retracting");
  const src = fs.readFileSync(path.join(root, "src/nativeGraphOverlay.ts"), "utf8");
  const fn = src.slice(src.indexOf("private patrolVesselReach("), src.indexOf("private patrolVesselMotion("));
  assert.ok(fn.includes('this.patrolPhase === "retract") return vesselGroupReach(0, n, 0, e).reach;'), "outer gate follows the last vessel to finish");
});

test("22: control - a drawn write vessel does retract when its target disappears", async () => {
  const J = await load("src/codexJellyfish.ts");
  const h = harness(J);
  h.j.ingestSignal({ state: "writing", targets: [{ query: "a.md", mode: "write" }], ttlMs: 60000 });
  h.run(1500);
  assert.equal(drawn(h.j).length, 1);
  h.j.targets.clear();
  h.frame();
  assert.equal(retracting(h.j).length, 1, "drawn vessel retracts after the target is gone");
});

test("regression: error -> waiting releases the expired error target and the eye mood", async () => {
  const J = await load("src/codexJellyfish.ts");
  const h = harness(J);
  h.j.ingestSignal({ state: "error", targets: [{ query: "a.md", mode: "error" }], ttlMs: 4000 });
  h.run(1000);
  assert.equal(h.j.getEyeMood(), "error");
  h.run(2000);
  h.j.ingestSignal({ state: "waiting", targets: [], ttlMs: 4000 });
  h.frame();
  assert.notEqual(h.j.getEyeMood(), "error", "waiting signal leaves error immediately");
  h.run(15000);
  assert.equal(h.j.state, "waiting");
  assert.equal(h.j.getEyeMood(), "wait", "mood is waiting after the error target expired");
  assert.equal([...h.j.targets.values()].filter((t) => t.mode === "error").length, 0, "expired error target removed");
  assert.equal(h.j.lastResolved.filter((r) => r.mode === "error").length, 0, "lastResolved has no error target");
});

test("regression: while still in error, expired targets are kept", async () => {
  const J = await load("src/codexJellyfish.ts");
  const h = harness(J);
  h.j.ingestSignal({ state: "error", targets: [{ query: "a.md", mode: "error" }], ttlMs: 4000 });
  h.run(8000);
  assert.equal(h.j.state, "error");
  assert.equal(h.j.targets.size, 1, "error target stays while state is error");
  assert.equal(h.j.getEyeMood(), "error");
});
