import {hostPalette} from "./fixtures/test-theme.mjs";
import test from "node:test";
import assert from "node:assert/strict";
import { build } from "esbuild";

const out = await build({ stdin:{contents:'export * from "./src/graphLayout";export {refreshTheme} from "./src/theme"',resolveDir:process.cwd()}, bundle: true, platform: "node", format: "esm", write: false });
const { refreshTheme, GalaxyMotion, NativeNodeLabels, applyNativeNodeDimming } =
  await import("data:text/javascript;base64," + Buffer.from(out.outputFiles[0].text).toString("base64"));

function graph(groups, singles = 0, scale = 1) {
  const nodes = [], links = [], galaxy = new GalaxyMotion();
  const add = id => nodes.push({ id, getSize: () => 10, x: 0, y: 0, circle: { visible: true, tint: 0x425465, alpha: 0.87 } });
  groups.forEach((count,i) => {
    const source = "star" + i;
    add(source);
    for (let j = 0; j < count; j++) {
      const target = source + "-" + j;
      add(target);
      links.push({ source, target });
    }
  });
  for (let i = 0; i < singles; i++) add("iso" + i);
  let time = 0;
  galaxy.enabled = true;
  const renderer = { nodes, links, nodeScale: 1, scale };
  const tick = (dt = 16) => galaxy.advance(renderer, time += dt, false);
  for (let i = 0; i < 70; i++) tick();
  return { galaxy, renderer, nodes, links, tick };
}

test("R10 system colour follows real ownership and leaves assigned or hidden fills alone", () => {
  const { galaxy, nodes } = graph([10, 8, 5], 10);
  const [hub, note] = nodes;
  const other = nodes.find(n => n.id === "star1");
  hostPalette(refreshTheme,true);
  const night = galaxy.accent(hub, true);
  assert.ok(night);
  assert.equal(galaxy.accent(note, true), night);
  assert.notEqual(galaxy.accent(other, true), night);
  hostPalette(refreshTheme,false);
  assert.notEqual(galaxy.accent(hub, false), night);
  for (const color of [0, 0x888888, { rgb: 0xeeeeee }]) {
    assert.equal(galaxy.accent({ ...note, color }, true), 0);
  }
  note.circle.tint = 0xff0066;
  assert.equal(galaxy.accent(note, true), 0);
  hub.circle.visible = false;
  assert.equal(galaxy.accent(hub, true), 0);
  assert.equal(note.circle.visible, true);
  assert.equal(note.circle.alpha, 0.87);
});

test("R10 active eye and bot labels clear on handoff, native hover, replacement and teardown", () => {
  const bot = { id: "bot", text: { renderable: true, alpha: 0.45 } };
  const eye = { id: "eye", text: { visible: true } };
  const old = { alpha: 0.36 };
  const other = { id: "other", text: old };
  const hidden = { id: "hidden", text: { renderable: false } };
  const renderer = { nodes: [bot, eye, other, hidden] };
  const mask = new NativeNodeLabels();
  mask.update(renderer, new Set(["bot", "hidden"]), ["eye"]);
  assert.equal(bot.text.renderable, false);
  assert.equal(bot.text.alpha, 0.45);
  assert.equal(eye.text.visible, false);
  assert.equal(old.alpha, 0.36);
  renderer.highlightNode = eye;
  mask.update(renderer, new Set(), ["eye", "other"]);
  assert.equal(eye.text.visible, true);
  assert.equal(bot.text.renderable, true);
  assert.equal(old.alpha, 0);
  other.text = { alpha: 0.12 };
  mask.update(renderer, new Set(), ["other"]);
  assert.equal(other.text.alpha, 0);
  assert.equal(old.alpha, 0.36);
  mask.reset();
  assert.equal(other.text.alpha, 0.12);
  assert.equal(hidden.text.renderable, false);
});

test("R10 solo is reversible without brightening faded host nodes or promoting names", () => {
  const { renderer, nodes } = graph([3,2,1]);
  const leaf = { view: { renderer } };
  nodes[1].circle.alpha = 0.08;
  nodes[2].text = { alpha: 0.23 };
  assert.equal(applyNativeNodeDimming(leaf, new Set(["star0"]), false), true);
  assert.equal(nodes[0].circle.alpha, 0.87);
  assert.equal(nodes[1].circle.alpha, 0.08);
  assert.equal(nodes[2].circle.alpha, 0.2);
  nodes[3].circle.alpha = 0.56;
  assert.equal(applyNativeNodeDimming(leaf, new Set(), true), false);
  assert.equal(nodes[2].circle.alpha, 0.87);
  assert.equal(nodes[3].circle.alpha, 0.56);
  assert.equal(nodes[2].text.alpha, 0.23);
});

test("R10 a stopped conjunction gives the small system a smooth tangential lead before contact", () => {
  const { galaxy, tick } = graph([44, 4]);
  // Isolate the near pass from ordinary orbital speed. Header 8, zone 9.
  const large = galaxy.model.subarray(8, 17), small = galaxy.model.subarray(17, 26);
  large[2] = large[7] = 800;
  small[2] = small[7] = 800 + large[1] + small[1] + 62;
  for (const z of [large, small]) z[3] = z[4] = z[5] = z[6] = z[8] = 0;
  const speeds = [];
  for (let frame = 0; frame < 90; frame++) {
    const x = small[7], y = small[8];
    tick();
    speeds.push(Math.hypot(x - small[7], y - small[8]));
  }
  assert.ok(speeds[10] > speeds[0] && speeds[89] < speeds[10]);
  assert.ok(Math.max(...speeds) < 1.67);
  assert.ok(small[8] > 60);
  assert.ok(Math.hypot(small[7] - large[7], small[8] - large[8]) - small[1] - large[1] > 100);
  assert.equal(large[7], 800);
});

test("R10 detached paired notes reserve room for both native-size health rings at overview zoom", () => {
  const { galaxy, renderer, nodes, links, tick } = graph([18, 14, 10], 2, 0.28);
  links.push({ source: "iso0", target: "iso1" });
  const pos = new Float64Array(4);
  for (let k = 0; k < 550; k++) tick(33);
  for (let i = 0; i < 2; i++) galaxy.writeTarget(nodes.length - 2 + i, "iso" + i, pos, 2 * i);
  const radius = nodes.at(-1).getSize() * renderer.scale;
  const diameter = 2 * (radius + (radius < 4 ? 4 : 6));
  assert.ok(Math.hypot(pos[0] - pos[2], pos[1] - pos[3]) * renderer.scale > diameter);
});

test("R10 densely swept central islands stay apart as graph zoom changes", () => {
  const { galaxy, renderer, tick } = graph([200,150,122,104,77,50,24], 380);
  let gap = Infinity;
  for (let i = 0; i < 1200; i++) {
    if (i === 350) renderer.scale = 0.28;
    if (i === 770) renderer.scale = 0.125;
    tick(33);
    if (i % 65) continue;
    const zones = galaxy.zones().zones;
    for (let j = 0; j < zones.length; j++) {
      const a = zones[j];
      for (let k = 0; k < j; k++) {
        const b = zones[k];
        gap = Math.min(gap, Math.hypot(a.x - b.x, a.y - b.y) - a.r - b.r);
      }
    }
  }
  assert.ok(gap > 0, "minimum margin " + gap);
});
