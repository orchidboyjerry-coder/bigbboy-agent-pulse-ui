import { test } from "node:test";
import assert from "node:assert/strict";
import { build } from "esbuild";

const { outputFiles } = await build({
  entryPoints: ["src/pulseKernel.ts"], bundle: true, format: "esm", platform: "node", write: false
});
const { kernel, floats } = await import("data:text/javascript;base64," + Buffer.from(outputFiles[0].contents).toString("base64"));

test("R10 dock membership dominates group, urgency and handoff rank", () => {
  const k = kernel();
  const full = [], compact = [];
  for (let g = 0; g < 4; g++) {
    const header = k.dock_order(g, 1, 1, 0, 0);
    const urgent = k.dock_order(g, 1, 0, 1, 1);
    const live = k.dock_order(g, 1, 0, 0, 1);
    const transfer = k.dock_order(g, 1, 0, 0, 0);
    const dormant = k.dock_order(g, 0, 0, 0, 0);
    assert.ok(header < urgent && urgent < live && live < transfer);
    full.push(header, urgent, live, transfer);
    compact.push(dormant, k.dock_order(g, 0, 1, 0, 0));
  }
  assert.ok(Math.max(...full) < Math.min(...compact));
});

function beam({ x = 320, y = 190, r = 24, tips = [], now = 500, bend = NaN, reverse = false } = {}) {
  const stride = 106;
  const v = floats(stride + tips.length);
  v.fill(0);
  v.set([620, 190, 0, 0, 0, 0, 20, 190, 1, Number(reverse), 0, 3]);
  v.set([bend, 16], 104);
  v.set(tips, stride);
  kernel().beam_paths(1, now, x, y, r, tips.length / 2);
  const pts = Array.from({length: 33}, (_, i) => [v[14 + 2 * i], v[15 + 2 * i]]);
  return { pts, bend: v[104], count: v[13], light: v.slice(80, 104) };
}

test("R10 route gives the eye room while preserving actual anchors, read/write and photon tails", () => {
  const tips = [20, 190, 450, 410, 500, 195];
  const f = beam({ tips }), b = beam({ reverse: true, tips });
  assert.deepEqual(f.pts[0], [620, 190]);
  assert.deepEqual(f.pts[32], [20, 190]);
  assert.deepEqual(b.pts, f.pts.slice().reverse());
  assert.equal(f.count, 3);
  assert.ok(f.light.every(Number.isFinite));
  assert.ok(Math.min(...f.pts.map(([x, y]) => Math.hypot(x - 320, y - 190))) > 35);
  assert.ok(Math.abs(f.pts[24][1] - 190) > 15, "separate when approaching a common node");
  assert.ok(f.light[0] < f.light[2] && b.light[0] > b.light[2]);
});

test("R10 vessel conflict alone reroutes crossing, smooths release and never moves endpoints", () => {
  const crossing = beam({x: 470, y: 146, tips: [225, 212]});
  const free = beam({r: 0});
  assert.notEqual(crossing.bend, free.bend);
  const next = beam({r: 0, now: 516, bend: crossing.bend});
  assert.ok(Math.abs(next.bend) < Math.abs(crossing.bend));
  assert.ok(Math.abs(next.bend) > Math.abs(crossing.bend) * 0.75);
  assert.deepEqual(next.pts[0], free.pts[0]);
  assert.deepEqual(next.pts[32], free.pts[32]);
  assert.notDeepEqual(beam({r: 0, now: 1017}).pts[10], free.pts[10]);
});
