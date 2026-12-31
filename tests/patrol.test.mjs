import test from "node:test";
import assert from "node:assert/strict";
import path from "node:path";
import esbuild from "esbuild";

import { fileURLToPath } from "node:url";
const root = fileURLToPath(new URL("..", import.meta.url));

async function load() {
  const res = await esbuild.build({
    entryPoints: [path.join(root, "src/patrolScheduler.ts")],
    bundle: true, write: false, format: "esm", platform: "node",
  });
  return import("data:text/javascript;base64," + Buffer.from(res.outputFiles[0].text, "utf8").toString("base64"));
}

const NOW = 1_800_000_000_000;
const OLD = NOW - 10 * 24 * 3600_000;

function vault(n, folder = (i) => (i < n / 2 ? "a" : "b")) {
  return Array.from({ length: n }, (_, i) => ({ id: folder(i) + "/n" + String(i).padStart(3, "0") + ".md", mtime: OLD, folder: folder(i) }));
}
function checked(states, nodes, at, health = "ok") {
  for (const n of nodes) states.set(n.id, { lastPatrolAt: at, lastCheckedMtime: n.mtime, lastHealth: health });
}

test("patrol tier 1: recently modified note is primary and pulls its 1-hop neighbours", async () => {
  const { pickPatrolBatch } = await load();
  const nodes = vault(20);
  const states = new Map();
  checked(states, nodes, NOW - 3600_000);
  nodes[7].mtime = NOW - 60_000;
  const links = new Map([[nodes[7].id, [nodes[1].id, nodes[2].id]], [nodes[3].id, [nodes[7].id]]]);
  const b = pickPatrolBatch({ nodes, links, now: NOW }, states);
  assert.equal(b.tier, 1);
  assert.equal(b.primary, nodes[7].id);
  assert.equal(b.nodes.length, 5);
  for (const id of [nodes[1].id, nodes[2].id, nodes[3].id]) assert.ok(b.nodes.includes(id), "1-hop neighbour " + id);
  assert.equal(b.companions.oneHop.length, 3);
});

test("patrol tier 1: newly created note and recently Bot-touched note count as hot", async () => {
  const { pickPatrolBatch } = await load();
  const nodes = vault(12);
  nodes.push({ id: "a/fresh.md", mtime: NOW - 5000, folder: "a" });
  const b = pickPatrolBatch({ nodes, links: new Map(), now: NOW }, new Map());
  assert.equal(b.tier, 1);
  assert.equal(b.primary, "a/fresh.md");
  const nodes2 = vault(12);
  const st2 = new Map();
  checked(st2, nodes2, NOW - 3600_000);
  nodes2[4].botTouchedAt = NOW - 20_000;
  const b2 = pickPatrolBatch({ nodes: nodes2, links: new Map(), now: NOW }, st2);
  assert.equal(b2.tier, 1);
  assert.equal(b2.primary, nodes2[4].id);
});

test("patrol tier 2: flagged error before warn, blind spots before rotation; orphan prefers same folder/tag", async () => {
  const { pickPatrolBatch } = await load();
  const nodes = vault(20);
  const states = new Map();
  checked(states, nodes, NOW - 7200_000);
  states.set(nodes[5].id, { lastPatrolAt: NOW - 7300_000, lastCheckedMtime: nodes[5].mtime, lastHealth: "warn" });
  states.set(nodes[9].id, { lastPatrolAt: NOW - 7300_000, lastCheckedMtime: nodes[9].mtime, lastHealth: "error" });
  let b = pickPatrolBatch({ nodes, links: new Map(), now: NOW }, states);
  assert.equal(b.tier, 2);
  assert.equal(b.primary, nodes[9].id, "error before warn");

  states.set(nodes[9].id, { lastPatrolAt: NOW - 7300_000, lastCheckedMtime: nodes[9].mtime, lastHealth: "warn" });
  nodes[9].tags = ["lesion"];
  nodes[15].tags = ["lesion"];
  b = pickPatrolBatch({ nodes, links: new Map([[nodes[9].id, [nodes[0].id]]]), now: NOW }, states);
  assert.equal(b.tier, 2);
  assert.ok([nodes[5].id, nodes[9].id].includes(b.primary));
  if (b.primary === nodes[9].id) {
    assert.ok(b.nodes.includes(nodes[15].id), "same-tag companion for warn/orphan primary");
    assert.ok(b.companions.folder.length >= 1);
  }

  const st3 = new Map();
  checked(st3, nodes, NOW - 1000_000);
  states.clear();
  const fresh = vault(20);
  const s = new Map();
  checked(s, fresh, NOW - 1000_000);
  s.delete(fresh[11].id);
  b = pickPatrolBatch({ nodes: fresh, links: new Map(), now: NOW }, s);
  assert.equal(b.tier, 2);
  assert.equal(b.primary, fresh[11].id, "never-patrolled blind spot");
  void st3;
});

test("patrol companions: 1-hop neighbours, then same folder, then oldest rotation fill", async () => {
  const { pickPatrolBatch } = await load();
  const nodes = vault(30, (i) => (i < 3 ? "hub" : i < 10 ? "near" : "far"));
  const states = new Map();
  nodes.forEach((n, i) => states.set(n.id, { lastPatrolAt: NOW - 100_000 + i * 1000, lastCheckedMtime: n.mtime, lastHealth: "ok" }));
  nodes[0].mtime = NOW - 1000;
  const links = new Map([[nodes[0].id, [nodes[20].id]]]);
  const b = pickPatrolBatch({ nodes, links, now: NOW }, states);
  assert.equal(b.primary, nodes[0].id);
  assert.equal(b.nodes[1], nodes[20].id, "1-hop neighbour first");
  assert.deepEqual(b.nodes.slice(2, 4).sort(), [nodes[1].id, nodes[2].id].sort(), "same-folder siblings next");
  assert.equal(b.nodes[4], nodes[3].id, "oldest remaining fills last slot");
  assert.equal(b.nodes.length, 5);
});

test("patrol tier 3: hub/index note plus its direct children when nothing is urgent", async () => {
  const { pickPatrolBatch } = await load();
  const nodes = vault(20, () => "k");
  const states = new Map();
  checked(states, nodes, NOW - 5000_000);
  const hub = nodes[2].id;
  const kids = [nodes[4].id, nodes[6].id, nodes[8].id, nodes[10].id];
  const links = new Map([[hub, kids]]);
  const b = pickPatrolBatch({ nodes, links, now: NOW }, states);
  assert.equal(b.tier, 3);
  assert.equal(b.primary, hub);
  for (const k of kids) assert.ok(b.nodes.includes(k));
  assert.equal(b.nodes.length, 5);
});

test("patrol tier 4 + full-vault rotation: ~145 notes all visited without circling one cluster", async () => {
  const { pickPatrolBatch, recordPatrolResult } = await load();
  const nodes = vault(145, (i) => "f" + (i % 9));
  const links = new Map();
  for (let i = 1; i < 145; i++) {
    const src = nodes[i % 6].id; // a few central hubs
    links.set(src, [...(links.get(src) || []), nodes[i].id]);
  }
  const states = new Map();
  let t = NOW;
  const seen = new Set();
  let batches = 0;
  while (seen.size < 145 && batches < 200) {
    const b = pickPatrolBatch({ nodes, links, now: t }, states);
    assert.ok(b.nodes.length === 5);
    assert.equal(new Set(b.nodes).size, 5, "no duplicate nodes in a batch");
    for (const id of b.nodes) {
      seen.add(id);
      recordPatrolResult(states, id, t, nodes.find((n) => n.id === id).mtime, "ok");
    }
    t += 3000;
    batches++;
  }
  assert.equal(seen.size, 145, "every note patrolled");
  assert.ok(batches <= Math.ceil(145 / 5) * 2, "rotation efficient, batches=" + batches);
  const tiers = new Set();
  for (let k = 0; k < 10; k++) {
    const b = pickPatrolBatch({ nodes, links, now: t }, states);
    tiers.add(b.tier);
    for (const id of b.nodes) recordPatrolResult(states, id, t, OLD, "ok");
    t += 3000;
  }
  assert.ok([...tiers].every((x) => x === 3 || x === 4), "steady state uses cluster/rotation tiers");
});

test("patrol batch shrinks to vault size when fewer than 5 notes", async () => {
  const { pickPatrolBatch } = await load();
  const nodes = vault(3);
  const b = pickPatrolBatch({ nodes, links: new Map(), now: NOW }, new Map());
  assert.equal(b.nodes.length, 3);
  assert.equal(pickPatrolBatch({ nodes: [], links: new Map(), now: NOW }, new Map()), null);
});

test("eyeball avoidance station: dense / spread / edge batches never cover the 5 targets and prefer open space", async () => {
  const { choosePatrolStation } = await load();
  const R = 34;
  const viewport = { width: 1200, height: 800 };
  const check = (name, targets, others) => {
    const st = choosePatrolStation({ targets, others, eyeballRadius: R, viewport });
    assert.ok(st, name + " station");
    for (const t of targets) {
      const d = Math.hypot(t.x - st.x, t.y - st.y);
      assert.ok(d >= st.required - 1e-6, name + ": eyeball covers target, d=" + d.toFixed(1) + " required=" + st.required);
      assert.ok(d >= R + 28, name + ": below R+28 clearance");
    }
    assert.ok(st.x >= R + 32 - 1e-6 && st.x <= viewport.width - R - 32 + 1e-6, name + " x margin");
    assert.ok(st.y >= R + 32 - 1e-6 && st.y <= viewport.height - R - 32 + 1e-6, name + " y margin");
    const again = choosePatrolStation({ targets, others, eyeballRadius: R, viewport });
    assert.deepEqual([again.x, again.y], [st.x, st.y], name + " deterministic");
    return st;
  };
  const dense = [{ x: 600, y: 400 }, { x: 630, y: 410 }, { x: 580, y: 430 }, { x: 615, y: 370 }, { x: 560, y: 395 }];
  const denseOthers = [];
  for (let i = 0; i < 40; i++) denseOthers.push({ x: 480 + (i % 8) * 35, y: 300 + Math.floor(i / 8) * 45 });
  const sd = check("dense", dense, denseOthers);
  assert.ok(sd.satisfied);
  const spread = [{ x: 300, y: 250 }, { x: 820, y: 260 }, { x: 560, y: 560 }, { x: 350, y: 520 }, { x: 800, y: 540 }];
  check("spread", spread, [{ x: 560, y: 400 }, { x: 600, y: 380 }]);
  const edge = [{ x: 40, y: 50 }, { x: 90, y: 70 }, { x: 60, y: 120 }, { x: 130, y: 40 }, { x: 110, y: 140 }];
  const se = check("edge", edge, [{ x: 200, y: 200 }]);
  assert.ok(se.satisfied, "edge station still clears targets");
  const ring = [];
  for (let a = -Math.PI / 2; a < Math.PI / 2; a += 0.15) ring.push({ x: 600 + Math.cos(a) * 150, y: 400 + Math.sin(a) * 150 });
  const so = choosePatrolStation({ targets: dense, others: ring, eyeballRadius: R, viewport });
  assert.ok(so.x < 600, "station avoids the crowded right side, x=" + so.x.toFixed(1));
  const kept = choosePatrolStation({ targets: dense, others: denseOthers, eyeballRadius: R, viewport, previous: { x: sd.ox + 2, y: sd.oy + 1 } });
  assert.equal(kept.kept, true);
  const replaced = choosePatrolStation({ targets: dense, others: denseOthers, eyeballRadius: R, viewport, previous: { x: 600, y: 400 } });
  assert.equal(replaced.kept, false);
  assert.ok(replaced.targetMin >= replaced.required);
});

test("persistent health markers: ok/unknown draw none, warn/error draw, recovery to ok clears", async () => {
  const { persistentHealthMarker, recordPatrolResult } = await load();
  assert.equal(persistentHealthMarker("ok"), null);
  assert.equal(persistentHealthMarker("green"), null);
  assert.equal(persistentHealthMarker("unknown"), null);
  assert.equal(persistentHealthMarker("warn"), "warn");
  assert.equal(persistentHealthMarker("yellow"), "warn");
  assert.equal(persistentHealthMarker("error"), "error");
  assert.equal(persistentHealthMarker("red"), "error");
  const states = new Map();
  recordPatrolResult(states, "a.md", 1, 1, "error");
  assert.equal(persistentHealthMarker(states.get("a.md").lastHealth), "error");
  recordPatrolResult(states, "a.md", 2, 1, "warn");
  assert.equal(persistentHealthMarker(states.get("a.md").lastHealth), "warn");
  recordPatrolResult(states, "a.md", 3, 1, "ok");
  assert.equal(persistentHealthMarker(states.get("a.md").lastHealth), null, "recovered node loses its marker");
});

test("activation links: only real Obsidian edges between completed batch nodes, never a completion-order chain", async () => {
  const { buildPatrolActivationLinks, patrolVisualRevealTimes } = await load();
  const order = [
    { nodeId: "C", finishedAt: 100.2 },
    { nodeId: "A", finishedAt: 100.4 },
    { nodeId: "E", finishedAt: 140 },
    { nodeId: "B", finishedAt: 141 },
    { nodeId: "D", finishedAt: 260 },
  ];
  const seq = ["C", "A", "E", "B", "D"];
  const edges = [["A", "D"], ["B", "C"], ["C", "B"], ["A", "Z"]];
  const links = buildPatrolActivationLinks(order, edges);
  // Exactly the two real edges whose both ends are in the batch; the duplicate reverse B-C collapses.
  assert.equal(links.length, 2);
  assert.ok(links.every((l) => l.kind === "edge"), "every link is a real edge");
  const ad = links.find((l) => (l.from === "A" && l.to === "D") || (l.from === "D" && l.to === "A"));
  assert.ok(ad, "real edge A-D highlighted");
  assert.equal(ad.activateIndex, 4);
  assert.equal(ad.activateAt, 260, "activated at the later endpoint's real finish");
  const bc = links.find((l) => (l.from === "B" && l.to === "C") || (l.from === "C" && l.to === "B"));
  assert.ok(bc, "real edge B-C highlighted");
  assert.equal(bc.activateIndex, 3);
  assert.equal(bc.activateAt, 141);
  assert.ok(!links.some((l) => l.from === "Z" || l.to === "Z"), "no edge to a node outside the batch");
  // Consecutive-in-completion-order pairs that are NOT real Obsidian edges must never be drawn.
  for (let i = 1; i < seq.length; i++) {
    const pair = [seq[i - 1], seq[i]];
    const real = edges.some(([a, b]) => (a === pair[0] && b === pair[1]) || (a === pair[1] && b === pair[0]));
    if (real) continue;
    assert.ok(!links.some((l) => pair.includes(l.from) && pair.includes(l.to)), "no synthetic link " + pair.join("->"));
  }
  const same = seq.map((id) => ({ nodeId: id, finishedAt: 50.1 }));
  const rv = patrolVisualRevealTimes(same);
  for (let i = 1; i < rv.length; i++) assert.ok(rv[i] - rv[i - 1] >= 140, "visual stagger");
  assert.ok(same.every((o) => o.finishedAt === 50.1), "real timestamps untouched");
  const spreadReveal = patrolVisualRevealTimes(order);
  assert.equal(spreadReveal[0], 100.2);
  assert.ok(spreadReveal[4] >= 260, "never earlier than the real finish");
  for (let i = 1; i < spreadReveal.length; i++) assert.ok(spreadReveal[i] - spreadReveal[i - 1] >= 140);
});

test("no real Obsidian link between the 5 inspected nodes => zero activation links, whatever the completion order", async () => {
  const { buildPatrolActivationLinks } = await load();
  const ids = ["n1.md", "n2.md", "n3.md", "n4.md", "n5.md"];
  const perms = [];
  const permute = (arr, pre = []) => {
    if (arr.length === 0) { perms.push(pre); return; }
    arr.forEach((x, i) => permute([...arr.slice(0, i), ...arr.slice(i + 1)], [...pre, x]));
  };
  permute(ids);
  assert.equal(perms.length, 120);
  for (const p of perms) {
    const order = p.map((id, i) => ({ nodeId: id, finishedAt: 100 + i * 0.3 }));
    assert.equal(buildPatrolActivationLinks(order, []).length, 0, "no edges at all => 0 links");
    // Real links exist in the vault, but only to notes outside the batch: still 0 links inside.
    const outside = ids.map((id) => [id, "outside/" + id]);
    assert.equal(buildPatrolActivationLinks(order, outside).length, 0, "outside neighbours are not drawn");
    // Self links are not node-to-node links.
    assert.equal(buildPatrolActivationLinks(order, ids.map((id) => [id, id])).length, 0);
  }
  // A real edge is emitted only once BOTH endpoints have really finished.
  const partial = [{ nodeId: "n1.md", finishedAt: 10 }, { nodeId: "n3.md", finishedAt: 12 }];
  assert.equal(buildPatrolActivationLinks(partial, [["n1.md", "n2.md"]]).length, 0, "other end not finished yet");
  const both = [...partial, { nodeId: "n2.md", finishedAt: 15.5 }];
  const got = buildPatrolActivationLinks(both, [["n1.md", "n2.md"]]);
  assert.equal(got.length, 1);
  assert.equal(got[0].kind, "edge");
  assert.equal(got[0].activateIndex, 2);
  assert.equal(got[0].activateAt, 15.5);

  // Source guard: the synthetic completion-order chain is gone from scheduler and overlay.
  const fs = await import("node:fs");
  const sched = fs.readFileSync(root + "/src/patrolScheduler.ts", "utf8");
  const overlay = fs.readFileSync(root + "/src/nativeGraphOverlay.ts", "utf8");
  assert.ok(!/kind:\s*"chain"/.test(sched) && !/"chain"\s*\|/.test(sched), "no chain kind in scheduler");
  assert.ok(!/order\[i - 1\]\.nodeId/.test(sched), "no order[i-1] -> order[i] chaining");
  assert.ok(!/kind === "chain"|kind: "chain"/.test(overlay), "overlay never draws chain links");
  const draw = overlay.slice(overlay.indexOf("private patrolCompletedEdges("), overlay.indexOf("private renderRepairOverlayRings("));
  assert.ok(draw.includes("metadataCache.resolvedLinks"), "edges come from resolvedLinks");
  assert.ok(draw.includes("buildPatrolActivationLinks(order, edges)") && draw.includes("patrolVisualRevealTimes(order)"));
  assert.ok(overlay.includes("this.patrolCompletedEdges(tips)") && !draw.includes("vesselCurve("), "verified edges tint the perimeter without chords");
  assert.ok(!/shadowBlur\s*=\s*[1-9]/.test(draw), "no shadowBlur on activation links");
});

test("real Codex task preempts idle patrol: idle vessels retract over 0.22s (reverse order) instead of fading", async () => {
  const V = await (async () => {
    const res = await esbuild.build({ entryPoints: [path.join(root, "src/livingVessel.ts")], bundle: true, write: false, format: "esm", platform: "node" });
    return import("data:text/javascript;base64," + Buffer.from(res.outputFiles[0].text, "utf8").toString("base64"));
  })();
  assert.equal(V.VESSEL_RETRACT_MS, 220);
  // Retraction shrinks the reach along the same curve and stays opaque until the last 20%.
  assert.equal(V.vesselGroupReach(0, 1, 0, 0).reach, 1);
  const mid = V.vesselGroupReach(0, 1, 0, 110);
  assert.ok(mid.reach > 0.4 && mid.reach < 0.6 && mid.alpha === 1, "half retracted, still opaque");
  assert.ok(V.vesselGroupReach(0, 1, 0, 200).alpha < 1, "fades only in the last 20%");
  assert.equal(V.vesselGroupReach(0, 1, 0, 220).reach, 0);
  // Reverse order: the last vessel starts retracting later.
  assert.equal(V.vesselGroupReach(0, 3, 0, 10).reach, 1);
  assert.ok(V.vesselGroupReach(2, 3, 0, 10).reach < 1);
  const fs = await import("node:fs");
  const src = fs.readFileSync(root + "/src/nativeGraphOverlay.ts", "utf8");
  // Control yields on the same frame: hold, pin and avoidance station are released immediately.
  const clear = src.slice(src.indexOf("const clearPatrol = (yieldFade"), src.indexOf("if (!enabled || realBusy || coords.size === 0)"));
  assert.ok(clear.includes("this.codexJellyfish.setIdlePatrolHold(false)"));
  assert.ok(clear.includes("this.codexJellyfish.pinIdlePatrolSpot(null)"));
  assert.ok(clear.includes("this.codexJellyfish.setIdlePatrolStation(null)"));
  assert.ok(clear.includes("this.patrolInspectGen++"), "in-flight idle inspection results are invalidated");
  assert.ok(src.includes("clearPatrol(realBusy)"));
  // Interrupted patrol vessels are drawn retracting (yieldMs drives vesselGroupReach), not faded by patrolYieldFade.
  assert.ok(!src.includes("patrolYieldFade("), "obsolete yield fade no longer drives interrupted patrol vessels");
  assert.ok(src.includes("vesselGroupReach(i, nV, 0, yieldMs"), "interrupted patrol vessels retract");
  assert.ok(src.includes("VESSEL_RETRACT_MS + 8 * VESSEL_STAGGER_MS"), "yield snapshot lives until the retraction ends");
});

test("optimization: unload blocks late layout-ready overlay reattach, and patrol label re-localizes", async () => {
  const fs = await import("node:fs");
  const overlay = fs.readFileSync(root + "/src/nativeGraphOverlay.ts", "utf8");
  const main = fs.readFileSync(root + "/src/main.ts", "utf8");
  assert.ok(main.includes("onLayoutReady"), "layout-ready hook exists");
  assert.ok(overlay.includes("private managerDestroyed = false;"));
  const sync = overlay.slice(overlay.indexOf("public syncLeaves(): void {"), overlay.indexOf("public syncLeaves(): void {") + 180);
  assert.ok(sync.includes("if (this.managerDestroyed) return;"), "syncLeaves must ignore calls after destroy");
  const destroy = overlay.slice(overlay.lastIndexOf("public destroy(): void {"));
  assert.ok(destroy.includes("this.managerDestroyed = true;"));
  assert.ok(overlay.includes("private formatPatrolHealthLabel()"));
  assert.ok(overlay.includes("const patrolLabel = this.formatPatrolHealthLabel();"));
  assert.ok(!overlay.includes("const nodeIds = Array.from(coords.keys());"), "idle patrol no longer allocates a discarded node id list");

  const res = await esbuild.build({
    entryPoints: [path.join(root, "src/featureI18n.ts")],
    bundle: true, write: false, format: "esm", platform: "node",
  });
  const mod = await import("data:text/javascript;base64," + Buffer.from(res.outputFiles[0].text, "utf8").toString("base64"));
  const seen = new Set();
  for (const lang of ["zh", "en", "ja", "ko", "de", "fr", "es", "pt"]) {
    const F = mod.getFeatureStrings(lang);
    const pass = F.patrolInspectSummary(5, 5, 0, 0, 0);
    const scan = F.patrolInspectScanning(5);
    assert.ok(pass.includes("5"), lang + " pass label keeps count");
    assert.ok(scan.includes("5"), lang + " scan label keeps count");
    if (lang !== "zh" && lang !== "ja") {
      assert.ok(!/[\u4e00-\u9fff]/.test(pass + scan), lang + " patrol label leaked Chinese");
    }
    seen.add(pass);
  }
  assert.equal(seen.size, 8, "patrol pass label is distinct in all 8 languages");
  assert.equal(mod.getFeatureStrings("zh").patrolInspectSummary(5, 5, 0, 0, 0), "体检通过 ×5");
});
