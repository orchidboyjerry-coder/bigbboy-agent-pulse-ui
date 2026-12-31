import test from "node:test";
import assert from "node:assert/strict";
import { build } from "esbuild";

const out = await build({ entryPoints: ["src/graphLayout.ts"], bundle: true, platform: "node", format: "esm", write: false });
const { NativeNodeAmbientFloat } =
  await import("data:text/javascript;base64," + Buffer.from(out.outputFiles[0].contents).toString("base64"));

function setup() {
  const scene = new NativeNodeAmbientFloat(), galaxy = scene.galaxy;
  const nodes = [], links = [], renderer = { nodes, links, scale: 1, nodeScale: 1 };
  function add(id) {
    const node = { id, x: 0, y: 0, getSize: () => 10, circle: { tint: 0x425465, alpha: 0.91, visible: true } };
    nodes.push(node);
    return node;
  }
  for (const id of ["A", "B", "C"]) {
    add(id);
    for (let i = 0; i < 8; i++) links.push({ source: id, target: add(id+i).id });
  }
  links.push({ source: add("pair-1"), target: add("pair-2") });
  const star = add("solo");
  scene.setGalaxy(true);
  let time = 0;
  function tick(dt = 16) {
    galaxy.advance(renderer, time += dt, false);
    scene.updateNodes(renderer, false, time, dt);
  }
  for (let i = 0; i < 100; i++) tick();
  function draw(node = star, r = 5, pt = { x: 0, y: 0 }, dark = true) {
    const stops = [], fills = [], curves = [], gradient = [];
    const ctx = {
      globalAlpha: 0.33, fillStyle: "#123456",
      createLinearGradient(...args) {
        gradient.push(...args);
        return { addColorStop(...args) { stops.push(args); } };
      },
      beginPath() {}, moveTo() {}, quadraticCurveTo(...args) { curves.push(args); },
      fill() { fills.push(this.globalAlpha); }
    };
    const visible = galaxy.paintWake(ctx, node, pt, r, galaxy.accent(node, dark), dark);
    assert.equal(ctx.globalAlpha, 0.33);
    assert.equal(ctx.fillStyle, "#123456");
    assert.equal(gradient.length, visible ? 4 : 0);
    const [x,y,u,v] = gradient;
    return { visible, stops, fills, curves, gradient, length: visible ? Math.hypot(u-x,v-y) : 0 };
  }
  return { galaxy, star, renderer, nodes, links, tick, draw };
}

test("R13 only a true singleton has a comet, never a hub, satellite or detached pair", () => {
  const { galaxy, nodes, links, star, draw, tick } = setup();
  assert.deepEqual(nodes.filter(n => draw(n).visible).map(n => n.id), ["solo"]);
  links.push({ source: "solo", target: "A" });
  tick();
  assert.equal(draw().visible, false);
  assert.equal(galaxy.wakes.size, 0);
  links.pop();
  tick();
  assert.ok(draw(star).visible);
  galaxy.reset();
  assert.equal(galaxy.wakes.size, 0);
  assert.equal(draw().visible, false);
});

test("R13 native group colour survives zoom, jet and dust follow the head on pan with no screen history", () => {
  const { star, draw } = setup();
  star.color = { rgb: 0xff7462 };
  star.circle.tint = 0xff7462;
  const before = { ...star.circle };
  const small = draw(star, 1.15);
  assert.equal(small.stops[0][1], "#ff7462");
  assert.equal(small.stops.at(-1)[1], "#ff746200");
  assert.ok(small.length >= 8 && small.length < 20);
  assert.equal(small.fills.length, 4);
  assert.equal(small.curves.length, 10);
  const pan = draw(star, 1.15, { x: 2100, y: -900 });
  for (const [i, xy] of pan.gradient.entries()) {
    assert.ok(Math.abs(xy - small.gradient[i] - (i%2 ? -900 : 2100)) < 1e-8);
  }
  const large = draw(star, 60);
  assert.ok(large.length > small.length && large.length < 64);
  assert.deepEqual(star.circle, before);
  star.circle.visible = false;
  assert.equal(draw().visible, false);
});

for (const dt of [16, 33]) test("R13 hovering steadily shortens and fades the real trail, then motion resumes at " + dt + " ms", () => {
  const { renderer, star, draw, tick } = setup();
  const active = draw();
  renderer.highlightNode = dt === 16 ? star : star.id;
  tick(dt);
  const held = draw();
  assert.ok(held.length < active.length && held.length > 0);
  assert.ok(held.fills[0] < active.fills[0] && held.fills[0] > 0);
  let length = held.length;
  for (let t = 0; t < 750; t += dt) {
    tick(dt);
    const curr = draw();
    assert.ok(curr.length <= length + 1e-6);
    length = curr.length;
  }
  assert.equal(length, 0);
  renderer.highlightNode = null;
  for (let t = 0; t < 1200; t += dt) { tick(dt); draw(); }
  assert.ok(draw().length > 8);
});

test("R13 a turn curves the tail back toward prior world motion, then straightens", () => {
  const { star, draw, tick } = setup();
  let x = star.x, y = star.y;
  function move(dx, dy) {
    tick(25);
    star.x = x += dx;
    star.y = y += dy;
    return draw();
  }
  for (let i = 0; i < 110; i++) move(0.5, 0);
  const slow = move(0.5, 0);
  assert.ok(slow.gradient[2] < -10 && Math.abs(slow.gradient[3]) < 0.2);
  for (let i = 0; i < 10; i++) move(0, 1);
  const bend = move(0, 1);
  assert.ok(bend.length > slow.length);
  assert.ok(bend.gradient[2] < -6 && bend.gradient[3] < -10);
  assert.ok(Math.abs(bend.curves[0][0]) < Math.abs(bend.gradient[2]) / 2);
  for (let i = 0; i < 110; i++) move(0, 1);
  const straight = move(0, 1);
  assert.ok(straight.gradient[3] < -10 && Math.abs(straight.gradient[2]) < 0.2);
});

test("R13 extreme native colours remain readable and a transient missing worker position cannot poison history", () => {
  const { star, draw, tick } = setup();
  star.color = star.circle.tint = 0;
  const black = draw();
  assert.equal(black.stops[0][1], "#000000");
  star.color = star.circle.tint = 0xffffff;
  star.x = NaN;
  star.y = undefined;
  const white = draw(star, 5, undefined, false);
  assert.equal(white.stops[0][1], "#ffffff");
  assert.notEqual(black.stops[1][1], white.stops[1][1]);
  for (let i = 0; i < 6; i++) {
    tick(16);
    const observed = draw();
    assert.ok(observed.visible && observed.gradient.every(Number.isFinite));
  }
});
