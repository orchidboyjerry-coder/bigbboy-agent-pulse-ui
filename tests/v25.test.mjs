import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import esbuild from "esbuild";

async function load(entry) {
  const built = await esbuild.build({
    entryPoints: [entry], bundle: true, loader: { ".png": "dataurl" }, write: false, format: "esm", platform: "node", logLevel: "silent",
    plugins: [{ name: "obsidian-stub", setup(b) { b.onResolve({ filter: /^obsidian$/ }, () => ({ path: path.resolve("tests/fixtures/obsidian-stub.js") })); } }],
  });
  return import("data:text/javascript;base64," + Buffer.from(built.outputFiles[0].text).toString("base64"));
}
const M = await load("src/v25Model.ts");
const G = await load("src/gargantuaCore.ts");
const I = await load("src/v24I18n.ts");
const T = await load("src/types.ts");
const rd = (p) => fs.readFileSync(p, "utf8");
const ov = rd("src/nativeGraphOverlay.ts");

const issue = (p, code, tier = "auto") => ({ id: p + code, path: p, code, tier, autoFix: tier === "auto" ? { kind: "fix-yaml-tabs" } : undefined });
const finding = (p, check, extra = {}) => ({ path: p, check, rule: check, severity: "warn", ...extra });

test("v25 palette matches the spec in both themes", () => {
  assert.equal(M.v25Palette(true).read, "#22d3ee");
  assert.equal(M.v25Palette(true).write, "#38bdf8");
  assert.equal(M.v25Palette(false).read, "#0891b2");
  assert.equal(M.v25Palette(false).write, "#2563eb");
  assert.equal(M.V25_DARK.haloAmber, "#8a5a14");
  assert.equal(M.V25_LIGHT.haloAmber, "#b7791f");
});

test("node status merges health, repair and conflicts; protected nodes are L3", () => {
  const st = M.buildNodeStatuses({
    findings: new Map([["a.md", [finding("a.md", "duplicates", { detail: "b.md" })]], ["c.md", [finding("c.md", "secrets", { severity: "alert" })]]]),
    repairs: [issue("a.md", "yaml-tabs"), issue("l3.md", "yaml-tabs")],
    conflicts: ["d.md"],
    isProtected: (p) => p === "l3.md",
  });
  assert.deepEqual(st.get("a.md").duplicates, ["b.md"]);
  assert.ok(st.get("a.md").issues.has("yaml"));
  assert.equal(st.get("a.md").tier, "l1");
  assert.equal(st.get("c.md").tier, "l2");
  assert.equal(st.get("d.md").issues.get("writeConflict"), 1);
  assert.equal(st.get("l3.md").tier, "l3");
  assert.equal(st.has("healthy.md"), false);
});

test("radar regroups the existing checks into six dimensions", () => {
  assert.equal(M.RADAR_DIMS.length, 6);
  assert.deepEqual(M.radarValues(new Map()), [1, 1, 1, 1, 1, 1]);
  const r = M.radarValues(new Map([["brokenAttachments", 1], ["writeConflict", 1], ["secrets", 1]]));
  assert.ok(r[0] < 1 && r[4] < 1 && r[5] < 1);
  assert.equal(r[1], 1); assert.equal(r[2], 1); assert.equal(r[3], 1);
  assert.equal(M.nodeScore(new Map()), 100);
});

test("black hole halo and pending ring share the war room summary", () => {
  const s = M.warRoomSummary([{ tier: "l1" }, { tier: "l2" }, { tier: "l3" }], 10);
  assert.deepEqual(s, { l1: 1, l2: 1, l3: 1, health: 80 });
  assert.ok(rd("src/v24WarRoom.ts").includes("warRoomSummary(m.items, m.totalNotes)"));
  assert.ok(ov.includes("warRoomSummary(wm.items, wm.totalNotes)"));
  assert.ok(!ov.includes("pendingCounts("));
});

test("halo tint is linear between 80 and 40, eases over 1.5s and leaves the core alone", () => {
  assert.equal(M.haloAmberMix(90), 0);
  assert.equal(M.haloAmberMix(60), 0.5);
  assert.equal(M.haloAmberMix(30), 1);
  const tw = new M.HaloTween();
  tw.set(1, 1000);
  assert.equal(tw.value(1750), 0.5);
  assert.equal(tw.value(2500), 1);
  const size = 256;
  const px = new Uint8ClampedArray(size * size * 4);
  for (let i = 0; i < px.length; i += 4) px.set([40, 120, 220, 255], i);
  const before = px.slice();
  G.tintHaloPixels(px, size, [0x8a, 0x5a, 0x14]);
  const at = (x, y) => (y * size + x) * 4;
  assert.deepEqual([...px.slice(at(128, 128), at(128, 128) + 4)], [...before.slice(at(128, 128), at(128, 128) + 4)]);
  assert.notDeepEqual([...px.slice(at(200, 128), at(200, 128) + 3)], [...before.slice(at(200, 128), at(200, 128) + 3)]);
});

test("repair ripple lasts 900ms and only verified repairs ripple", () => {
  assert.deepEqual(M.repairRipple(0, 5), { r: 5, alpha: 0.8, width: 2 });
  const mid = M.repairRipple(450, 5);
  assert.equal(mid.r, 12.5);
  assert.ok(Math.abs(mid.alpha - 0.4) < 1e-9);
  assert.equal(M.repairRipple(900, 5), null);
  const before = [issue("a.md", "yaml-tabs"), issue("b.md", "yaml-tabs")];
  assert.deepEqual(M.verifiedRepairs(["a.md", "b.md"], before, [issue("b.md", "yaml-tabs")]), ["a.md"]);
  assert.ok(!ov.includes("triggerRepairRipple("));
});

test("recurrence counts repaired issues that come back", () => {
  const r = new M.RecurrenceTracker();
  r.noteRepaired("a.md", ["yaml-tabs"]);
  r.observe([issue("a.md", "yaml-tabs")]);
  r.observe([issue("a.md", "yaml-tabs")]);
  assert.equal(r.count("a.md"), 1);
  r.observe([]);
  assert.equal(r.count("a.md"), 0);
  r.observe([issue("a.md", "yaml-tabs")]);
  assert.equal(r.count("a.md"), 2);
  r.forget("a.md");
  r.observe([issue("a.md", "yaml-tabs")]);
  assert.equal(r.count("a.md"), 0);
});

test("snooze lasts one hour", () => {
  const s = new M.SnoozeStore();
  s.snooze("a.md", 0);
  assert.ok(s.isSnoozed("a.md", 3599_999));
  assert.ok(!s.isSnoozed("a.md", 3600_000));
});

test("recycling reports aged records once and keeps the trail", () => {
  const log = new M.RecycleLog();
  const trail = [{ id: "x", ts: 0 }, { id: "y", ts: 3000_000 }];
  const now = 3700_000;
  assert.deepEqual(log.take(trail, now).map((r) => r.id), ["x"]);
  assert.deepEqual(log.take(trail, now + 1000), []);
  assert.equal(trail.length, 2);
  log.add(2, now);
  assert.equal(log.lastHour(now + 10), 2);
  assert.equal(log.lastHour(now + 3600_000), 0);
  assert.ok(!rd("src/sessionStore.ts").includes("recycleExpiredTrail"));
});

test("at most three beams animate per frame", () => {
  const b = new M.BeamBudget();
  assert.deepEqual([b.take(), b.take(), b.take(), b.take()], [true, true, true, false]);
  b.reset();
  assert.equal(b.take(), true);
  assert.ok(ov.includes("beamBudget: this.v25Budget"));
  assert.ok(ov.includes("this.codexJellyfish.takeBeam = null;"));
  assert.ok(ov.includes("new Phase2Tracker(6000, 2600)"));
});

test("avatar activity bars and offline events use real data", () => {
  const bars = M.activityBars([{ botId: "a", ts: 119_000 }, { botId: "b", ts: 119_000 }], "a", 120_000);
  assert.equal(bars.length, 8);
  assert.equal(bars[7], 1);
  assert.equal(bars.slice(0, 7).reduce((x, y) => x + y, 0), 0);
  assert.ok(M.isOfflineEvent({ state: "offline" }));
  assert.ok(!M.isOfflineEvent({ state: "idle" }));
  assert.ok(ov.includes("getOfflineBotIds: () => this.manager.getOfflineBotIds()"));
});

test("L1 auto-repair is off by default and skips protected, blocked and non-L1 work", () => {
  assert.equal(T.DEFAULT_SETTINGS.enableL1AutoRepair, false);
  const list = [issue("a.md", "yaml-tabs"), issue("p.md", "yaml-tabs"), issue("r.md", "yaml-tabs"), issue("c.md", "orphan-node", "confirm")];
  const opts = { isProtected: (p) => p === "p.md", blocked: (p) => p === "r.md" };
  assert.deepEqual(M.l1AutoCandidates(list, { ...opts, enabled: false }), []);
  assert.deepEqual(M.l1AutoCandidates(list, { ...opts, enabled: true }).map((i) => i.path), ["a.md"]);
  assert.ok(ov.includes("settings.enableL1AutoRepair !== true"));
});

test("hover card placement avoids the black hole", () => {
  const p = M.placeCard({ ax: 400, ay: 300, w: 280, h: 220, vw: 1200, vh: 800, core: { x: 560, y: 420, r: 40 } });
  const hit = 600 > p.left && 520 < p.left + 280 && 460 > p.top && 380 < p.top + 220;
  assert.equal(hit, false);
});

test("v25 wiring keeps native node colors and removes the duplicate war room button", () => {
  const css = rd("styles.css");
  assert.ok(!/canvas:not\(\.t1p-overlay-canvas\)[^{]*\{[^}]*opacity: 0\.05/.test(css));
  assert.ok(!rd("src/v24WarRoom.ts").includes("t1p-v24-war-launch"));
  assert.ok(!css.includes("t1p-v24-war-launch"));
  assert.ok(ov.includes("applyNativeNodeDimming(this.leaf, solo, this.nodesDimmed, 0.2)"));
  assert.ok(ov.includes("dispatchNodesToBot(this.manager.getApp(), bot, [nodeId]"));
  assert.ok(ov.includes('"data-v25": "follow"'));
  assert.ok(ov.includes("const R = 44;"));
});

test("new v25 strings exist in all eight languages", () => {
  const keys = ["dimLinks", "dimContent", "dimRelation", "dimFresh", "dimConsistent", "dimSafe", "recentTouch", "snoozed", "dragSnooze", "recycled", "offline", "l1Auto", "idlePatrolCtl"];
  assert.deepEqual(Object.keys(I.V24_STRINGS).sort(), ["de", "en", "es", "fr", "ja", "ko", "pt", "zh"]);
  for (const [lang, S] of Object.entries(I.V24_STRINGS)) {
    for (const k of keys) {
      assert.ok(typeof S[k] === "string" && S[k].trim(), lang + "." + k);
    }
    if (lang !== "en") assert.ok(keys.filter((k) => S[k] !== I.V24_STRINGS.en[k]).length >= keys.length - 2, lang + " translated");
  }
  const zh = keys.map((k) => I.V24_STRINGS.zh[k]).join("");
  assert.ok(!/[鏈關時離動檢靜節該開鬆鐘]/u.test(zh));
});

test("avatar-to-avatar links use one 45° PCB trace on the outer anchor", async () => {
  const B = await load("src/beamRenderer.ts");
  const r = new B.BeamRenderer();
  r.addHandoffArc("a", "b", "#0284c7", "2, 132, 199", false);
  const start = r.handoffArcs[0].startedAt;
  r.addDispatchTrace("b", "a", "#059669", "5, 150, 105");
  assert.equal(r.handoffArcs.length, 1, "same pair is not duplicated");
  assert.equal(r.handoffArcs[0].startedAt, start);
  r.addDispatchTrace("a", "c", "#0284c7", "2, 132, 199");
  assert.equal(r.handoffArcs.length, 2);
  assert.ok(r.handoffArcs.every((h) => h.durationMs === 2600));
  assert.deepEqual([...r.getHandoffEndpoints(start)].sort(), ["a", "b", "c"]);
  assert.equal(r.getHandoffEndpoints(performance.now() + 2700).size, 0);

  const src = rd("src/beamRenderer.ts");
  assert.ok(src.includes("const renderLegacyPcbTrunk = true;"));
  const tail = src.slice(src.indexOf("const renderLegacyPcbTrunk"));
  assert.ok(tail.includes("input.getBotHandoffAnchorPoint(arc.fromBotId)"));
  assert.ok(!tail.includes("input.getBotAnchorPoint("));
  const p2 = ov.slice(ov.indexOf("private renderPhase2Visuals("), ov.indexOf("public handlePhase2CapsuleClick("));
  assert.ok(!p2.includes("activeArcs("));
  assert.ok(ov.includes("effectiveFlags(this.manager.getSettings()).dispatchArcs"));
  assert.ok(ov.indexOf("this.syncHandoffTraces(effPerf);") < ov.indexOf("this.renderer.render(this.ctx, {"));
  assert.ok(rd("src/dockPanel.ts").includes('card.toggleClass("is-handoff", on)'));

  const css = rd("styles.css");
  assert.ok(!/is-active \.t1p-anchor-right \{ opacity: 0; \}/.test(css));
  assert.ok(css.includes(".t1p-card.is-idle:not(.is-patrolling):not(.is-handoff) {"));
  assert.ok(css.includes(".t1p-card.is-idle.is-handoff {"));
  for (const side of ["right", "left"]) {
    const m = css.match(new RegExp("\\.t1p-graph-host \\.t1p-dock\\.t1p-dock-frameless\\.is-" + side + " \\{ " + side + ": (\\d+)px; \\}"));
    assert.ok(m && Number(m[1]) >= 32, side + " dock leaves room for traces");
  }
});

test("avatar circuit traces keep fixed inner-first lanes and finish the transfer", async () => {
  const J = await load("src/jellyfishPhysics.ts");
  assert.equal(J.allocateInnermostPcbLane([], 0, 100), 0);
  assert.equal(J.allocateInnermostPcbLane([{ lane: 0, y1: 50, y2: 150 }], 0, 100), 1);
  assert.equal(J.allocateInnermostPcbLane([{ lane: 1, y1: 50, y2: 150 }], 0, 100), 0);
  assert.equal(J.computeFixedPcbLaneBusX(950, 0, false, 1000), 959);
  assert.ok(J.computeFixedPcbLaneBusX(950, 1, false, 1000) > 960);
  assert.equal(J.computeFixedPcbLaneBusX(50, 0, true, 1000), 41);
  assert.equal(J.allocatePortSlot([]), 0);
  assert.notEqual(J.allocatePortSlot([0]), 0);
  const f = J.pcbTransferFrame(600, 2600);
  assert.equal(f.progress, 1);
  assert.equal(f.alpha, 1);
  assert.ok(J.pcbTransferFrame(2500, 2600).alpha < 1);
});

test("cross-engine pulse keeps canvas save/restore balanced so later frames are not dimmed", () => {
  const src = fs.readFileSync("src/interactiveBridge.ts", "utf8");
  assert.equal((src.match(/ctx\.save\(\)/g) || []).length, (src.match(/ctx\.restore\(\)/g) || []).length);
});
