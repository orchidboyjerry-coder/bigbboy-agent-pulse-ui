import test from "node:test";
import assert from "node:assert/strict";
import { build } from "esbuild";

const out = await build({ entryPoints: ["src/graphLayout.ts"], bundle: true, platform: "node", format: "esm", write: false });
const { NativeNodeAmbientFloat } =
  await import("data:text/javascript;base64," + Buffer.from(out.outputFiles[0].text).toString("base64"));

function graph(systems, islands = 0) {
  const scene = new NativeNodeAmbientFloat(), galaxy = scene.galaxy;
  const nodes = [], links = [], renderer = { nodes, links, scale: 1, nodeScale: 1 };
  const add = id => nodes.push({ id, x: 0, y: 0, getSize: () => 10 });
  systems.forEach((count, i) => {
    const source = "hub" + i;
    add(source);
    for (let j = 0; j < count; j++) {
      const target = source + "-" + j;
      add(target);
      links.push({ source, target });
    }
  });
  for (let i = 0; i < islands; i++) add("island" + i);
  let time = 0;
  scene.setGalaxy(true);
  const tick = (dt = 16, frozen = false) => galaxy.advance(renderer, time += dt, frozen);
  for (let i = 0; i < 90; i++) tick();
  const zone = i => galaxy.model.subarray(8 + 9 * i, 17 + 9 * i);
  const draw = () => scene.updateNodes(renderer, false, time, 16);
  return { scene, galaxy, renderer, nodes, tick, zone, draw };
}

test("R12 an all-island vault keeps circulating without touching, including the central exclusion zone", () => {
  const { galaxy, tick } = graph([], 26);
  const start = galaxy.zones().zones;
  assert.equal(start.length, 27);
  assert.ok(galaxy.outerRadius() > 0);
  tick(9000, true);
  assert.deepEqual(galaxy.zones().zones, start);
  let prev = start, gap = Infinity, jump = 0;
  for (let j = 0; j < 300; j++) {
    tick(33);
    const zones = galaxy.zones().zones;
    zones.forEach((a, i) => {
      jump = Math.max(jump, Math.hypot(a.x - prev[i].x, a.y - prev[i].y));
      for (let k = 0; k < i; k++) {
        const b = zones[k];
        gap = Math.min(gap, Math.hypot(a.x - b.x, a.y - b.y) - a.r - b.r);
      }
      if (j === 299 && a.key !== "core") assert.ok(Math.hypot(a.x - start[i].x, a.y - start[i].y) > 100);
    });
    prev = zones;
  }
  assert.ok(gap > 0 && jump < 3.44);
});

// Hold the hubs still so only a change of distance can alter the gravitational pull.
function passing(distance, opposite = false) {
  const { galaxy, zone, tick } = graph([28, 20, 15], 1);
  galaxy.model[3] = 4000;
  for (let i = 0; i < 3; i++) {
    const z = zone(i);
    z[4] = z[5] = z[6] = 0;
    z[2] = i ? 2000 : 1000;
    z[3] = i ? (i === 1 ? 1 : -1) * Math.PI / 2 : opposite ? Math.PI : 0;
    z[7] = z[2] * Math.cos(z[3]);
    z[8] = z[2] * Math.sin(z[3]);
  }
  const hub = zone(0), island = zone(3);
  island[7] = 1000 + hub[1] + island[1] + 52 + distance;
  island[8] = island[5] = 0;
  island[6] = 20;
  return { hub, island, tick };
}

test("R12 a drifting island bends toward the nearby star, accelerates past its rim and escapes", () => {
  const near = passing(160), far = passing(160, true);
  near.tick();
  far.tick();
  assert.ok(near.island[5] < far.island[5] - 0.025);
  const { hub, island, tick } = passing(5);
  let peak = 0, gap = 0;
  for (let i = 0; i < 500; i++) {
    tick();
    gap = Math.hypot(island[7] - hub[7], island[8] - hub[8]) - hub[1] - island[1];
    assert.ok(gap > 0);
    peak = Math.max(peak, Math.hypot(island[5], island[6]));
  }
  assert.ok(peak > 40 && peak > Math.hypot(island[5], island[6]) + 8);
  assert.ok(island[8] > 140 && gap > 135);
});

test("R12 satellites travel nested ellipses, sweeping the inner orbit faster", () => {
  const { galaxy, tick, zone } = graph([50, 10, 6]);
  const m = galaxy.model, hub = zone(0);
  const orbit = Array.from(galaxy.index.values()).filter(i => m[i] === 0 && m[i + 1] > 0)
    .sort((a, b) => m[a + 1] - m[b + 1]);
  const inner = orbit[0], outer = orbit.at(-1);
  const angle = p => Math.atan2(m[p + 5] - hub[8], m[p + 4] - hub[7]);
  const delta = (a, b) => Math.atan2(Math.sin(a - b), Math.cos(a - b));
  let min = 1, max = 0, fast = 0, slow = 0;
  for (let i = 0; i < 1900; i++) {
    const a = angle(inner), b = angle(outer);
    tick(33);
    fast += delta(angle(inner), a);
    slow += delta(angle(outer), b);
    const r = Math.hypot(m[inner + 4] - hub[7], m[inner + 5] - hub[8]) / m[inner + 1];
    min = Math.min(min, r);
    max = Math.max(max, r);
  }
  assert.ok(min > 0.83 && min < 0.88 && max > 0.99 && max <= 1.001);
  assert.ok(fast > 2 * Math.PI && fast > 2 * slow && slow > 0);
});

test("R12 hovering holds only its native target and release survives an intervening worker write", () => {
  const { renderer, nodes, tick, draw } = graph([14, 10, 5]);
  draw();
  const [focus, other] = nodes;
  const { x, y } = focus, bx = other.x, by = other.y;
  renderer.highlightNode = focus;
  for (let i = 0; i < 100; i++) { tick(); draw(); }
  assert.ok(Math.hypot(focus.x - x, focus.y - y) < 1e-6);
  assert.ok(Math.hypot(other.x - bx, other.y - by) > 5);
  renderer.highlightNode = null;
  focus.x = 9000;
  focus.y = -9000;
  tick(); draw();
  assert.ok(Math.hypot(focus.x - x, focus.y - y) < 1);
  for (let i = 0; i < 90; i++) { tick(); draw(); }
  assert.ok(Math.hypot(focus.x - x, focus.y - y) > 5);
});

test("R12 only a moving drag releases a bounded impulse and the wake follows the true velocity", () => {
  const { galaxy, renderer, nodes, zone, tick, draw } = graph([], 1);
  const [star] = nodes;
  draw();
  const z = zone(0);
  renderer.dragNode = star;
  star.fx = star.x; star.fy = star.y;
  tick(); draw();
  star.fx += 300;
  tick(); draw();
  const before = z[5], x = z[7], y = z[8], released = star.x;
  star.fx = star.fy = renderer.dragNode = null;
  tick(); draw();
  assert.ok(z[5] > before + 25);
  assert.ok(Math.hypot(z[7] - x, z[8] - y) < 1.67 && Math.abs(star.x - released) < 1);
  const trails = [];
  const ctx = {
    createLinearGradient(...points) { trails.push(points); return { addColorStop() {} }; },
    beginPath() {}, moveTo() {}, quadraticCurveTo() {}, fill() {}
  };
  const graphStar = { x: 0, y: 0 };
  const wake = () => galaxy.paintWake(ctx, star, graphStar, 6, "#abcdef");
  wake();
  assert.equal(trails.length, 1);
  const [sx, sy, tx, ty] = trails[0];
  assert.ok((tx - sx) * z[5] + (ty - sy) * z[6] < 0);
  renderer.dragNode = star;
  wake();
  assert.equal(trails.length, 1);
});

test("R12 a stationary native drag with no fixed-coordinate fields neither jumps nor adds thrust", () => {
  const { renderer, nodes, zone, tick, draw } = graph([], 1);
  const control = graph([], 1);
  draw();
  const [star] = nodes;
  const { x, y } = star;
  renderer.dragNode = star.id;
  for (let i = 0; i < 30; i++) {
    tick(); draw();
    control.tick();
    assert.equal(star.x, x);
    assert.equal(star.y, y);
  }
  renderer.dragNode = null;
  tick(); draw(); control.tick();
  assert.deepEqual(zone(0), control.zone(0));
});
