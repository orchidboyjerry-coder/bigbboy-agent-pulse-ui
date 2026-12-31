import test from "node:test";
import assert from "node:assert/strict";
import { build } from "esbuild";

const out = await build({ entryPoints: ["src/graphLayout.ts"], bundle: true, platform: "node", format: "esm", write: false });
const { GalaxyMotion } = await import("data:text/javascript;base64," + Buffer.from(out.outputFiles[0].text).toString("base64"));

function swarm(total, satellites = []) {
  const g = new GalaxyMotion(), nodes = [], links = [];
  g.enabled = true;
  const add = id => nodes.push({ id, x: 0, y: 0, getSize: () => 10 });
  satellites.forEach((count, i) => {
    const source = "hub" + i;
    add(source);
    for (let j = 0; j < count; j++) {
      const target = source + "-" + j;
      add(target);
      links.push({ source, target });
    }
  });
  const count = total - nodes.length;
  for (let i = 0; i < count; i++) add("日记/孤岛-" + i.toString().padStart(4, "0"));
  let now = 0;
  const renderer = { nodes, links, scale: 1, nodeScale: 1 };
  const tick = (dt = 33, frozen = false) => g.advance(renderer, now += dt, frozen);
  tick();
  const zone = i => g.model.subarray(8 + 9 * i, 17 + 9 * i);
  const comets = Array.from({ length: count }, (_, i) => zone(g.model[1] + i));
  return { g, nodes, tick, zone, comets };
}

for (const [total, satellites] of [[26, []], [450, [18, 14, 11, 6, 5, 3, 3]], [1100, [200, 150, 122, 104, 77, 50, 24]]]) {
  test("R14 independent comet courses and speeds at " + total + " nodes", () => {
    const { g, tick, comets } = swarm(total, satellites);
    const n = comets.length;
    assert.equal(g.model[2] - g.model[1], n);
    const speeds = comets.map(z => Math.hypot(z[5], z[6])).sort((a, b) => a - b);
    assert.equal(new Set(speeds).size, n);
    assert.ok(speeds[Math.floor(n * .9)] > 1.45 * speeds[Math.floor(n * .1)]);
    const paths = new Float64Array(n), old = comets.map(z => z.slice(7));
    for (let frame = 0; frame < 450; frame++) {
      tick();
      let prograde = 0, retrograde = 0, inward = 0, outward = 0;
      for (const [i, z] of comets.entries()) {
        const [vx, vy, x, y] = z.subarray(5);
        const step = Math.hypot(x - old[i][0], y - old[i][1]);
        assert.ok(step <= 8 * g.model[4] * .033 + 1e-8);
        old[i][0] = x; old[i][1] = y;
        paths[i] += step;
        // Opposite sides of a single rotating disk already move in different
        // screen directions. Measure each course in its *local* radial frame.
        const r = Math.hypot(x, y);
        const tangent = (x * vy - y * vx) / r, radial = (x * vx + y * vy) / r;
        if (tangent > 4) prograde++;
        if (tangent < -4) retrograde++;
        if (radial > 4) outward++;
        if (radial < -4) inward++;
      }
      assert.ok(Math.min(prograde, retrograde) >= n * .2);
      assert.ok(Math.min(inward, outward) >= n * .08);
    }
    assert.ok(Math.min(...paths) > 65);
  });
}

test("R14 pause and topology reorder preserve each note's velocity and course", () => {
  const { g, nodes, tick, zone } = swarm(12);
  for (let i = 0; i < 90; i++) tick();
  const stored = new Map(nodes.map(n => [n.id, zone(g.owner.get(n.id)).slice(4)]));
  nodes.reverse();
  tick(9000, true);
  for (const n of nodes) assert.deepEqual(zone(g.owner.get(n.id)).slice(4), stored.get(n.id));
});

test("R14 closing comets steer before contact and separate without a jump", () => {
  const { g, tick, comets: [a, b] } = swarm(2);
  for (let i = 0; i < 90; i++) tick();
  a.set([32, 0, -44, 480], 5);
  b.set([-32, 0, 44, 480], 5);
  let min = Infinity, lateral = 0;
  for (let i = 0; i < 100; i++) {
    tick(16);
    const gap = Math.hypot(a[7] - b[7], a[8] - b[8]) - a[1] - b[1];
    if (min > g.model[4] * 1.41) lateral = Math.max(lateral, Math.abs(a[6] - b[6]));
    min = Math.min(min, gap);
  }
  assert.ok(lateral > 12);
  assert.ok(min > g.model[4] * 1.39);
  assert.ok(Math.hypot(a[7] - b[7], a[8] - b[8]) > a[1] + b[1] + min + 8);
});
