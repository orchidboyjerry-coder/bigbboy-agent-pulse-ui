globalThis.window = globalThis;
import test from "node:test";
import assert from "node:assert/strict";
import path from "node:path";
import fs from "node:fs";
import esbuild from "esbuild";

import { fileURLToPath } from "node:url";
const root = fileURLToPath(new URL("..", import.meta.url));

async function load(entry, platform = "node") {
  const res = await esbuild.build({
    entryPoints: [path.join(root, entry)],
    bundle: true, write: false, format: "esm", platform,
    external: ["obsidian"],
    alias: { obsidian: path.join(root, "tests/fixtures/obsidian-stub.js") },
  });
  return import("data:text/javascript;base64," + Buffer.from(res.outputFiles[0].text, "utf8").toString("base64"));
}

const E = await load("src/phase2Ecosystem.ts");

test("phase 2: every cross-platform actor source is classified", () => {
  const c = (o) => E.classifyActorSource(o);
  assert.equal(c({ id: "chatgpt-main", name: "ChatGPT" }), "chatgpt");
  assert.equal(c({ id: "claude-web", name: "Claude" }), "claude");
  assert.equal(c({ id: "gemini-app" }), "gemini");
  assert.equal(c({ id: "ollama-llama3" }), "ollama");
  assert.equal(c({ id: "codex" }), "codex");
  assert.equal(c({ id: "cursor-agent" }), "localAgent");
  assert.equal(c({ id: "mcp-filesystem", toolName: "mcp" }), "mcp");
  assert.equal(c({ id: "daily-cron" }), "routine");
  assert.equal(c({ id: "domain:brain" }), "domain");
  assert.equal(c({ id: "human-alice" }), "human");
  assert.equal(c({ id: "self" }), "self");
  assert.equal(c({ id: "device-laptop" }), "device");
  assert.equal(c({ id: "a01", name: "A01" }), "team");
  assert.equal(c({ id: "a01", source: "human" }), "human", "explicit source wins");
  assert.equal(c({ id: "x", source: "not-a-source" }), "team", "unknown explicit source falls back");
});

test("phase 2: sources map into four collapsible groups", () => {
  assert.deepEqual(E.AVATAR_GROUPS, ["aiTeam", "localTools", "external", "devices"]);
  for (const s of ["team", "chatgpt", "claude", "gemini", "self"]) assert.equal(E.groupOfSource(s), "aiTeam", s);
  for (const s of ["codex", "localAgent", "mcp", "ollama"]) assert.equal(E.groupOfSource(s), "localTools", s);
  for (const s of ["routine", "human"]) assert.equal(E.groupOfSource(s), "external", s);
  for (const s of ["domain", "device"]) assert.equal(E.groupOfSource(s), "devices", s);
});

test("phase 2: presets and per-source toggles", () => {
  const min = E.presetSources("minimal");
  assert.equal(min.team, true);
  assert.equal(min.codex, true);
  assert.equal(min.self, true);
  assert.equal(min.chatgpt, false);
  const std = E.presetSources("standard");
  assert.equal(std.device, false);
  assert.equal(std.chatgpt, true);
  for (const s of E.ACTOR_SOURCES) assert.equal(E.presetSources("full")[s], true, s);
  const eff = E.effectiveSources({ phase2Preset: "minimal", phase2Sources: { chatgpt: true, team: false } });
  assert.equal(eff.chatgpt, true);
  assert.equal(eff.team, false);
  assert.equal(E.sourceVisible({ id: "gemini-x" }, { phase2Preset: "minimal" }), false);
  assert.equal(E.sourceVisible({ id: "gemini-x" }, { phase2Preset: "full" }), true);
});

test("phase 2: feature flags default by preset and honor explicit toggles", () => {
  const std = E.effectiveFlags({});
  for (const k of E.PHASE2_FLAG_KEYS) assert.equal(std[k], true, k);
  const min = E.effectiveFlags({ phase2Preset: "minimal" });
  assert.equal(min.workflowBeams, false);
  assert.equal(min.dispatchArcs, false);
  assert.equal(min.loadRing, false);
  assert.equal(min.groupedBar, true);
  assert.equal(min.blockedBadge, true);
  const custom = E.effectiveFlags({ phase2Preset: "minimal", phase2WorkflowBeams: true, phase2GroupedBar: false });
  assert.equal(custom.workflowBeams, true);
  assert.equal(custom.groupedBar, false);
});

test("phase 2: grouped layout highlights active/alerting and collapses dormant", () => {
  const items = [
    { id: "a", source: "team", status: "dormant" },
    { id: "b", source: "claude", status: "active" },
    { id: "c", source: "chatgpt", status: "alert" },
    { id: "d", source: "codex", status: "dormant" },
    { id: "e", source: "domain", status: "blocked" },
  ];
  const g = E.layoutGroups(items, {}, true);
  assert.deepEqual(g.map((x) => x.group), ["aiTeam", "localTools", "devices"]);
  const ai = g[0];
  assert.deepEqual(ai.items.map((i) => i.id), ["c", "b", "a"]);
  assert.deepEqual(ai.visible.map((i) => i.id), ["c", "b"]);
  assert.equal(ai.collapsedCount, 1);
  assert.equal(ai.hasAlert, true);
  assert.equal(g[1].visible.length, 0, "all-dormant group collapses fully");
  assert.equal(g[1].collapsedCount, 1);
  const expanded = E.layoutGroups(items, { aiTeam: true }, true);
  assert.equal(expanded[0].visible.length, 3);
  const off = E.layoutGroups(items, {}, false);
  assert.equal(off[0].visible.length, 3, "grouping off shows everything");
});

test("phase 2: workflow phases research / draft / archive / review-return", () => {
  const w = (o) => E.classifyWorkflowPhase(o);
  assert.equal(w({ stage: "research" }), "research");
  assert.equal(w({ process_label: "", processLabel: "verify sources" }), "research");
  assert.equal(w({ processLabel: "\u67e5\u8bc1\u6765\u6e90" }), "research");
  assert.equal(w({ stage: "draft" }), "draft");
  assert.equal(w({ processLabel: "\u8d77\u8349\u65b9\u6848" }), "draft");
  assert.equal(w({ direction: "write" }), "draft");
  assert.equal(w({ stage: "archive" }), "archive");
  assert.equal(w({ processLabel: "\u5f52\u6863" }), "archive");
  assert.equal(w({ stage: "review-return" }), "reviewReturn");
  assert.equal(w({ action: "rejected" }), "reviewReturn");
  assert.equal(w({ processLabel: "\u590d\u6838\u6253\u56de" }), "reviewReturn");
  assert.equal(w({ state: "reading" }), "research");
  assert.equal(w({}), "other");
  const styles = ["research", "draft", "archive", "reviewReturn"].map((p) => E.WORKFLOW_STYLE[p]);
  assert.equal(new Set(styles.map((s) => s.color)).size, 4, "four distinct phase colors");
  assert.equal(new Set(styles.map((s) => s.dash.join(","))).size, 4, "four distinct dash patterns");
});

test("phase 2: concurrent beams aggregate per bot+node with priority phase", () => {
  const now = 100000;
  const ev = [
    { botId: "a", nodeId: "n1", phase: "research", ts: now - 100 },
    { botId: "a", nodeId: "n1", phase: "draft", ts: now - 50 },
    { botId: "a", nodeId: "n1", phase: "reviewReturn", ts: now - 10 },
    { botId: "a", nodeId: "n2", phase: "archive", ts: now - 10 },
    { botId: "b", nodeId: "n1", phase: "draft", ts: now - 10 },
    { botId: "a", nodeId: "n1", phase: "draft", ts: now - 9000 },
  ];
  const agg = E.aggregateBeams(ev, 4000, now);
  assert.equal(agg.length, 3, "stale event dropped, bundles merged");
  const a1 = agg.find((x) => x.botId === "a" && x.nodeId === "n1");
  assert.equal(a1.count, 3);
  assert.equal(a1.phase, "reviewReturn");
  assert.equal(a1.phases.draft, 1);
});

test("phase 2: dispatch vs handoff arcs between avatars", () => {
  const h = E.detectDispatchArc({ bot_id: "e01", handoff_to: "e04" }, 5);
  assert.deepEqual(h, { from: "e01", to: "e04", kind: "handoff", ts: 5 });
  const d = E.detectDispatchArc({ bot_id: "a01", handoff_to: "e01", action: "dispatch" }, 6);
  assert.equal(d.kind, "dispatch");
  const p = E.detectDispatchArc({ bot_id: "e04", parent_bot_id: "e01", process_label: "\u6d3e\u5355" }, 7);
  assert.deepEqual(p, { from: "e01", to: "e04", kind: "dispatch", ts: 7 });
  assert.equal(E.detectDispatchArc({ bot_id: "e01" }), null);
  assert.equal(E.detectDispatchArc({ bot_id: "e01", handoff_to: "e01" }), null);
});

test("phase 2: blocked / awaiting-decision detection", () => {
  assert.equal(E.isBlockedOrAwaiting({ state: "waiting" }), true);
  assert.equal(E.isBlockedOrAwaiting({ state: "blocked" }), true);
  assert.equal(E.isBlockedOrAwaiting({ status_text: "awaiting decision" }), true);
  assert.equal(E.isBlockedOrAwaiting({ process_label: "\u5f85\u62cd\u677f" }), true);
  assert.equal(E.isBlockedOrAwaiting({ stage: "\u963b\u585e" }), true);
  assert.equal(E.isBlockedOrAwaiting({ state: "writing", status_text: "ok" }), false);
});

test("phase 2: load / quota ring ratio and colors", () => {
  assert.equal(E.computeLoadRatio({ activeTargets: 3, capacity: 6 }), 0.5);
  assert.equal(E.computeLoadRatio({ activeTargets: 30, capacity: 6 }), 1);
  assert.equal(E.computeLoadRatio({ activeTargets: 0, quotaUsed: 90, quotaLimit: 100 }), 0.9);
  assert.equal(E.loadRingColor(0.2), "var(--color-cyan)");
  assert.equal(E.loadRingColor(0.7), "var(--color-yellow)");
  assert.equal(E.loadRingColor(0.9), "var(--color-orange)");
});

test("phase 2: tracker records beams and arcs, expires them, exposes bundle details", () => {
  const tr = new E.Phase2Tracker(6000, 5000);
  const now = 1000000;
  tr.recordBeam("a", "n1", "research", "look up", now - 100);
  tr.recordBeam("a", "n1", "draft", "write", now - 50);
  tr.recordBeam("a", "n2", "archive", "old", now - 20000);
  tr.recordArc(E.detectDispatchArc({ bot_id: "a", handoff_to: "b" }, now - 10), "");
  tr.recordArc(null, "");
  assert.equal(tr.recentBeams(now).length, 2);
  assert.equal(tr.activeArcs(now).length, 1);
  assert.equal(tr.latestPhaseFor("a", now), "draft");
  assert.equal(tr.hasLive(now), true);
  const d = E.bundleDetails(tr.recentBeams(now), "a", "n1");
  assert.deepEqual(d.map((x) => x.label), ["write", "look up"]);
  assert.equal(tr.hasLive(now + 60000), false);
});

test("phase 2 i18n: 8 locales, identical keys, no empty values, no Traditional Chinese", async () => {
  const I = await load("src/featureI18n.ts");
  const map = I.getPhase2Map();
  const langs = ["zh", "en", "ja", "ko", "de", "fr", "es", "pt"];
  assert.deepEqual(Object.keys(map).sort(), [...langs].sort());
  const keys = Object.keys(map.zh).sort();
  const trad = /[\u5011\u9019\u500b\u4f86\u6642\u6703\u8aaa\u5f8c\u767c\u73fe\u958b\u95dc\u8a2d\u6aa2\u8207\u7232\u9ad4\u9ede\u7121\u5716\u66f8\u5beb\u6a19\u8a18\u9304\u61c9\u8a72\u5f9e\u5c07\u9084\u9032\u904e\u9019\u6a23\u7a2e\u689d\u554f\u984c\u9078\u64c7\u986f\u8acb\u8b93\u7d66\u4e26\u65bc\u5be6\u969b\u6771\u8eca\u9580\u9577\u5b78\u570b\u8a9e\u9f8d\u9cf3\u842c\u5c08\u696d\u6771\u7d72]/;
  for (const l of langs) {
    assert.deepEqual(Object.keys(map[l]).sort(), keys, l + " key parity");
    for (const k of keys) {
      const v = map[l][k];
      const s = typeof v === "function" ? v(2) : v;
      assert.ok(typeof s === "string" && s.trim().length > 0, l + "." + k);
      if (typeof v === "function") assert.ok(s.includes("2"), l + "." + k + " keeps placeholder");
      if (l === "zh") assert.ok(!trad.test(s), "Traditional char in zh." + k + ": " + s);
    }
  }
  assert.equal(I.getPhase2Strings("fr").g_aiTeam, map.fr.g_aiTeam);
  const T = await load("src/types.ts");
  assert.equal(T.DEFAULT_SETTINGS.language, "zh", "plugin default language is zh");
  assert.equal(I.getPhase2Strings(T.DEFAULT_SETTINGS.language).g_aiTeam, map.zh.g_aiTeam, "default zh");
  assert.ok(/[\u4e00-\u9fff]/.test(I.getPhase2Strings("zh").g_aiTeam), "zh strings are Chinese");
  for (const l of ["en", "de", "fr", "es", "pt"]) {
    for (const k of keys) {
      const v = map[l][k];
      const s = typeof v === "function" ? v(2) : v;
      assert.ok(!/[\u4e00-\u9fff]/.test(s), l + "." + k + " contains CJK");
    }
  }
});

test("phase 2: module bundles for the browser (no node builtins)", async () => {
  const src = fs.readFileSync(path.join(root, "src/phase2Ecosystem.ts"), "utf8");
  assert.ok(!/from\s+["']node:/.test(src));
  const B = await load("src/phase2Ecosystem.ts", "browser");
  assert.equal(typeof B.layoutGroups, "function");
});

test("phase 2: wiring present in dock, overlay, settings; version stays 0.20.1; no purple", () => {
  const rd = (f) => fs.readFileSync(path.join(root, f), "utf8");
  const dock = rd("src/dockPanel.ts");
  assert.ok(dock.includes("applyPhase2Layout"));
  assert.ok(dock.includes("t1p-p2-blocked"));
  assert.ok(dock.includes("t1p-p2-load"));
  assert.ok(dock.includes("getActiveAgents"));
  const ov = rd("src/nativeGraphOverlay.ts");
  assert.ok(ov.includes("renderPhase2Visuals"));
  assert.ok(ov.includes("handlePhase2CapsuleClick"));
  assert.ok(ov.includes("recordPhase2"));
  assert.ok(!dock.includes("getDomainFolders"));
  const st = rd("src/settings.ts");
  for (const k of ["phase2GroupedBar", "phase2WorkflowBeams", "phase2BeamAggregation", "phase2DispatchArcs", "phase2BlockedBadge", "phase2LoadRing"]) assert.ok(st.includes(k), k);
  assert.ok(st.includes("eventsEnabled") && !st.includes("addAgent"));
  assert.equal(JSON.parse(rd("manifest.json")).version, "0.20.1");
  const css = rd("styles.css");
  assert.ok(dock.includes('cls: "t1p-p2-avatar-wrap"'), "avatar wrapper");
  assert.ok(/\.t1p-p2-avatar-wrap \{[^}]*position: relative;/.test(css), "wrapper relative");
  assert.ok(/\.t1p-p2-load \{[^}]*inset: -3px;/.test(css), "ring inset -3px");
  const p2 = css.slice(css.indexOf("Phase 2: grouped avatar bar"));
  assert.ok(p2.length > 100);
  const purple = /purple|violet|rebeccapurple|\b(medium|blue|dark)?orchid\b|#(?:a855f7|9333ea|8b5cf6|7c3aed|6d28d9|5b21b6|4c1d95|c026d3|d946ef|a78bfa|8b5cf6|7e22ce|6b21a8|581c87|c084fc|d8b4fe|e9d5ff|a21caf|86198f|701a75)\b|rgba?\(\s*(?:1[2-6][0-9]|168)\s*,\s*(?:[0-9]|[1-9][0-9]|1[0-1][0-9])\s*,\s*(?:2[0-2][0-9]|23[0-9]|24[0-9])\s*[,)]|hsla?\(\s*2[6-9][0-9]\b/i;
  assert.ok(!purple.test(p2.replace(/zero purple/g, "")), "no purple in phase 2 css");
  const eco = rd("src/phase2Ecosystem.ts");
  assert.ok(!purple.test(eco), "no purple in phase 2 ecosystem code");
  const dStart = dock.indexOf("  private phase2StatusOf(");
  const dEnd = dock.indexOf("  private rebuildCardsIfNeeded(", dStart);
  assert.ok(dStart > 0 && dEnd > dStart, "phase 2 dock block located");
  const dockSrc = dock.slice(dStart, dEnd);
  assert.ok(!purple.test(dockSrc), "no purple in phase 2 dock code");
  assert.ok(!p2.includes("!important"));
  const pkg = JSON.parse(rd("package.json"));
  assert.ok(pkg.scripts.test.includes("tests/phase2.test.mjs"));
});
