import test from "node:test";
import assert from "node:assert/strict";
import esbuild from "esbuild";

async function load(entry) {
  const built = await esbuild.build({ entryPoints: [entry], bundle: true, loader: { ".png": "dataurl" }, write: false, format: "esm", platform: "node", logLevel: "silent" });
  return import("data:text/javascript;base64," + Buffer.from(built.outputFiles[0].text).toString("base64"));
}
const layout = await load("src/graphLayout.ts");

function star(hub, n, links) {
  for (let i = 0; i < n; i++) links.push({ source: hub, target: hub + "_l" + i });
}

test("hub selection: top 3 always, 4th-7th need >=3 links and >=2x median", () => {
  const links = [];
  const ids = [];
  const degs = [20, 12, 8, 5, 4, 3, 2];
  degs.forEach((d, i) => { ids.push("h" + i); star("h" + i, d, links); });
  for (const l of links) if (!ids.includes(l.target)) ids.push(l.target);
  ids.push("iso");
  const hubs = layout.selectGalaxyHubs(ids, links);
  // 7th has 2 links -> stop at 6
  assert.deepEqual(hubs.map((h) => h.id), ["h0", "h1", "h2", "h3", "h4", "h5"]);
  for (let i = 1; i < hubs.length; i++) {
    assert.ok(hubs[i].sizeFactor < hubs[i - 1].sizeFactor, "size descends");
    assert.ok(hubs[i].lapSeconds < hubs[i - 1].lapSeconds, "smaller hubs lap faster");
  }
  assert.ok(hubs[0].sizeFactor > 3.1 && hubs[0].sizeFactor <= 3.2 + 1e-9);
  assert.ok(Math.abs(hubs[hubs.length - 1].sizeFactor - 1.6) < 1e-9);
  assert.ok(Math.abs(hubs[0].lapSeconds - 540) < 1e-9);
  assert.ok(Math.abs(hubs[hubs.length - 1].lapSeconds - 270) < 1e-9);
});

test("hub selection keeps top 3 even when small, and bidirectional links count once", () => {
  const links = [{ source: "a", target: "b" }, { source: "b", target: "a" }, { source: "a", target: "c" }];
  const hubs = layout.selectGalaxyHubs(["a", "b", "c", "d"], links);
  assert.equal(hubs[0].id, "a");
  assert.equal(hubs[0].degree, 2);
  assert.equal(hubs.length, 3);
});

test("eyeball station sits outside every star system", () => {
  const zones = [{ key: "a", x: 300, y: 300, r: 80 }, { key: "b", x: 480, y: 300, r: 60 }];
  const st = layout.chooseZoneStation(zones, 0, { x: 360, y: 300 }, 30, null, null);
  for (const z of zones) assert.ok(Math.hypot(st.x - z.x, st.y - z.y) >= z.r + 30 - 1e-6);
  const p = layout.pushOutOfZones(zones, 310, 300, 30);
  assert.ok(Math.hypot(p.x - 300, p.y - 300) >= 110 - 1e-6);
});
