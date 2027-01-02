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

const C = await load("src/phase4Center.ts");
const NOW = 1_000_000;

function inputs() {
  return {
    health: new Map([
      ["brain/a.md", [{ check: "brokenLinks", rule: "missing", severity: "warn" }]],
      ["brain/secret.md", [{ check: "secrets", rule: "github-token", severity: "alert" }]],
      ["brain/clean.md", []],
    ]),
    conflicts: [{ path: "brain/shared.md", actors: [{ name: "A01" }, { name: "E01" }], lastTs: NOW - 5 }],
    sessions: new Map([
      ["e04", { state: "waiting", bot: { name: "QA" }, statusText: "" }],
      ["e01", { state: "writing", bot: { name: "RD" } }],
      ["e02", { state: "error", isError: true, bot: { name: "RS" } }],
    ]),
    radar: {
      available: true,
      ports: [{ label: "events", up: true }, { label: "web", up: false }],
      git: { dirty: 3 },
      tests: { fail: 2, buildOk: true, passRate: 80 },
      resourceVerdict: { cpu: "ok", mem: "warn", disk: "alert" },
      resources: { cpuPct: 10, memPct: 95, diskFreePct: 3 },
      hotChanges: [],
    },
    platform: [
      { id: "github:r", kind: "github", name: "r", status: "alert", detail: "CI failure" },
      { id: "process:MyApp", kind: "process", name: "MyApp", status: "alert", detail: "stopped" },
      { id: "host:win", kind: "host", name: "win", status: "active", detail: "online" },
    ],
    isBlocked: (e) => e.state === "waiting",
  };
}

test("phase 4: collects alerts from phases 1-3 and sorts by severity", () => {
  const list = C.collectAlerts(inputs(), {}, NOW);
  const keys = list.map((a) => a.key);
  for (const k of ["health:brain/a.md:brokenLinks:missing", "health:brain/secret.md:secrets:github-token", "conflict:brain/shared.md", "blocked:e04", "blocked:e02:error", "radar:port:web", "radar:tests", "radar:disk", "radar:mem", "platform:github:r", "platform:process:MyApp"]) {
    assert.ok(keys.includes(k), "missing " + k);
  }
  assert.ok(!keys.some((k) => k.includes("clean.md")), "clean notes produce no alert");
  assert.ok(!keys.includes("blocked:e01"), "normal writing session is not an alert");
  assert.ok(!keys.includes("radar:port:events"), "healthy port is not an alert");
  const ranks = list.map((a) => ({ alert: 0, warn: 1, info: 2 })[a.severity]);
  for (let i = 1; i < ranks.length; i++) assert.ok(ranks[i] >= ranks[i - 1], "sorted by severity");
  assert.equal(list.find((a) => a.key === "platform:process:MyApp").severity, "warn");
  assert.equal(list.find((a) => a.key === "radar:disk").detail, "3%");
});

test("phase 4: master switch, alert-center switch and per-source toggles (negative paths)", () => {
  assert.deepEqual(C.collectAlerts(inputs(), { phase4Enabled: false }, NOW), []);
  assert.deepEqual(C.collectAlerts(inputs(), { phase4AlertCenter: false }, NOW), []);
  const noHealth = C.collectAlerts(inputs(), { phase4IncludeHealth: false }, NOW);
  assert.ok(!noHealth.some((a) => a.source === "health"));
  assert.ok(noHealth.some((a) => a.source === "conflict"));
  const only = C.collectAlerts(inputs(), { phase4IncludeHealth: false, phase4IncludeConflicts: false, phase4IncludeBlocked: false, phase4IncludeRadar: false }, NOW);
  assert.ok(only.length > 0 && only.every((a) => a.source === "platform"));
  const none = C.collectAlerts(inputs(), { phase4IncludeHealth: false, phase4IncludeConflicts: false, phase4IncludeBlocked: false, phase4IncludeRadar: false, phase4IncludePlatform: false }, NOW);
  assert.deepEqual(none, []);
});

test("phase 4: empty / unavailable inputs are safe", () => {
  assert.deepEqual(C.collectAlerts({}, {}, NOW), []);
  const r = inputs();
  r.radar.available = false;
  const list = C.collectAlerts(r, {}, NOW);
  assert.ok(!list.some((a) => a.source === "radar"), "unavailable radar yields no radar alerts");
  const ok = inputs();
  ok.radar.tests = { fail: 0, buildOk: true, passRate: 100 };
  ok.radar.resourceVerdict = { cpu: "ok", mem: "ok", disk: "ok" };
  ok.radar.ports = [];
  assert.ok(!C.collectAlerts(ok, {}, NOW).some((a) => a.source === "radar"));
  const build = inputs();
  build.radar.tests = { fail: 0, buildOk: false, passRate: null };
  assert.equal(C.collectAlerts(build, {}, NOW).find((a) => a.key === "radar:tests").code, "buildFailed");
});

test("phase 4: duplicate inputs collapse to one alert per key", () => {
  const r = inputs();
  r.conflicts.push({ path: "brain/shared.md", actors: [{ name: "A01" }], lastTs: NOW });
  const list = C.collectAlerts(r, {}, NOW);
  assert.equal(list.filter((a) => a.key === "conflict:brain/shared.md").length, 1);
});

test("phase 4: acknowledge and snooze hide alerts, snooze expires, resolved alerts reset", () => {
  const store = new C.P4AckStore();
  const list = C.collectAlerts(inputs(), {}, NOW);
  store.acknowledge("conflict:brain/shared.md");
  store.snooze("radar:disk", 10, NOW);
  let vis = store.visible(list, NOW);
  assert.ok(!vis.some((a) => a.key === "conflict:brain/shared.md"));
  assert.ok(!vis.some((a) => a.key === "radar:disk"));
  assert.equal(store.hiddenCount(list, NOW), 2);
  vis = store.visible(list, NOW + 11 * 60000);
  assert.ok(vis.some((a) => a.key === "radar:disk"), "snooze expires");
  assert.ok(!vis.some((a) => a.key === "conflict:brain/shared.md"), "ack persists while alert exists");
  store.prune(list.filter((a) => a.key !== "conflict:brain/shared.md"), NOW);
  assert.ok(store.visible(list, NOW).some((a) => a.key === "conflict:brain/shared.md"), "recurring alert re-appears after resolution");
  store.snooze("radar:mem", -5, NOW);
  assert.ok(!store.visible(list, NOW + 29 * 60000).some((a) => a.key === "radar:mem"), "invalid snooze falls back to 30 min");
  store.reset();
  assert.equal(store.visible(list, NOW).length, list.length);
});

test("phase 4: severity counts and worst level", () => {
  const list = C.collectAlerts(inputs(), {}, NOW);
  const c = C.countBySeverity(list);
  assert.equal(c.total, list.length);
  assert.equal(c.alert + c.warn + c.info, list.length);
  assert.equal(C.worstP4(list), "alert");
  assert.equal(C.worstP4([]), "ok");
  assert.equal(C.worstP4([{ key: "x", source: "radar", severity: "warn", subject: "", code: "", detail: "", ts: 0 }]), "warn");
});

test("phase 4: cross-phase overview aggregates phases 1-3", () => {
  const ov = C.buildOverview(inputs());
  assert.equal(ov.healthNotes, 2);
  assert.equal(ov.conflicts, 1);
  assert.equal(ov.activeSessions, 3);
  assert.equal(ov.blocked, 2);
  assert.equal(ov.portsUp, 1);
  assert.equal(ov.portsTotal, 2);
  assert.equal(ov.gitDirty, 3);
  assert.equal(ov.passRate, 80);
  assert.equal(ov.diskFreePct, 3);
  assert.equal(ov.platformOnline, 1);
  assert.equal(ov.platformTotal, 3);
  const empty = C.buildOverview({});
  assert.equal(empty.gitDirty, null);
  assert.equal(empty.portsTotal, 0);
});

test("phase 4: clipboard summary is plain text and never includes secret values", () => {
  const list = C.collectAlerts(inputs(), {}, NOW);
  const txt = C.formatAlertSummary(list, (a) => a.subject + " " + a.code, "HEADER");
  const lines = txt.split("\n");
  assert.equal(lines[0], "HEADER");
  assert.equal(lines.length, list.length + 1);
  assert.ok(txt.includes("github-token"), "rule name only");
});

test("phase 4: browser bundle clean (no node builtins)", async () => {
  const src = fs.readFileSync(path.join(root, "src/phase4Center.ts"), "utf8");
  assert.ok(!/from\s+["']node:/.test(src));
  const B = await load("src/phase4Center.ts", "browser");
  assert.equal(typeof B.collectAlerts, "function");
});

test("phase 4 i18n: 8 locales, identical keys, no empty values, no Traditional Chinese", async () => {
  const I = await load("src/featureI18n.ts");
  const map = I.getPhase4Map();
  const langs = ["zh", "en", "ja", "ko", "de", "fr", "es", "pt"];
  assert.deepEqual(Object.keys(map).sort(), [...langs].sort());
  const keys = Object.keys(map.zh).sort();
  const trad = /[們這個來時會說後發現開關設檢與為體點無圖書寫標記記錄應該從將還進過這樣種條問題選擇顯請讓給並於實際東車門長學國語龍鳳萬專業絲]/;
  for (const l of langs) {
    assert.deepEqual(Object.keys(map[l]).sort(), keys, l + " key parity");
    for (const k of keys) {
      const v = map[l][k];
      const s = typeof v === "function" ? v(4) : v;
      assert.ok(typeof s === "string" && s.trim().length > 0, l + "." + k);
      if (typeof v === "function") assert.ok(s.includes("4"), l + "." + k + " keeps placeholder");
      if (l === "zh") assert.ok(!trad.test(s), "Traditional char in zh." + k + ": " + s);
      if (["en", "de", "fr", "es", "pt"].includes(l)) assert.ok(!/[\u4e00-\u9fff]/.test(s), l + "." + k + " contains CJK");
    }
  }
  const T = await load("src/types.ts");
  assert.equal(T.DEFAULT_SETTINGS.language, "zh");
  assert.equal(I.getPhase4Strings("zh").centerTitle, map.zh.centerTitle);
  assert.notEqual(map.en.centerTitle, map.zh.centerTitle);
});

test("phase 4: wiring, version 0.20.1, zero purple, allowed z-index, no writes, npm test wiring", () => {
  const rd = (f) => fs.readFileSync(path.join(root, f), "utf8");
  const ov = rd("src/nativeGraphOverlay.ts");
  assert.ok(ov.includes("renderPhase4CenterSection"));
  assert.ok(ov.includes("this.renderPhase4CenterSection();"));
  const st = rd("src/settings.ts");
  for (const k of ["phase4Enabled", "phase4AlertCenter", "phase4IncludeConflicts", "phase4IncludeBlocked", "phase4SnoozeMin", "phase4Overview"]) assert.ok(st.includes(k), k);
  assert.ok(!st.includes("phase4IncludeHealth"), "health findings do not have a second alert page");
  assert.equal((ov.match(/t1p-repair-panel t1p-health-panel/g) || []).length, 1);
  assert.equal(JSON.parse(rd("manifest.json")).version, "0.20.1");
  assert.equal(JSON.parse(rd("package.json")).version, "0.20.1");
  const css = rd("styles.css");
  const p4 = css.slice(css.indexOf("Phase 4: unified operations center"));
  assert.ok(p4.length > 100);
  const purple = /purple|violet|rebeccapurple|\b(?:medium|blue|dark)?orchid\b|#(?:a855f7|9333ea|8b5cf6|7c3aed|6d28d9|5b21b6|4c1d95|c026d3|d946ef|a78bfa|7e22ce|6b21a8|581c87|c084fc|d8b4fe|e9d5ff|a21caf|86198f|701a75)\b|rgba?\(\s*(?:1[2-6][0-9]|168)\s*,\s*(?:[0-9]|[1-9][0-9]|1[0-1][0-9])\s*,\s*(?:2[0-2][0-9]|23[0-9]|24[0-9])\s*[,)]|hsla?\(\s*2[6-9][0-9]\b/i;
  assert.ok(purple.test("#8b5cf6") && purple.test("rgba(139, 92, 246, .5)"), "guard itself works");
  assert.ok(!purple.test(p4.replace(/zero purple/g, "")), "no purple in phase 4 css");
  assert.ok(!purple.test(rd("src/phase4Center.ts")), "no purple in phase 4 code");
  assert.ok(!p4.includes("!important"));
  for (const m of p4.matchAll(/z-index:\s*(\d+)/g)) assert.ok(["10", "20", "40", "60"].includes(m[1]));
  const code = rd("src/phase4Center.ts");
  assert.ok(!/writeFile|appendFile|vault\.modify|requestUrl|fetch\(/.test(code), "no writes or network");
  assert.ok(JSON.parse(rd("package.json")).scripts.test.includes("tests/phase4.test.mjs"));
});

// ---------- Phase 4: knowledge evolution & smart insights ----------
const K = await load("src/phase4Insights.ts");
const note = (p, content, extra = {}) => ({ path: p, basename: p.split("/").pop().replace(/\.md$/, ""), content, links: [], ...extra });
const UUID = "projects/12345678-1234-4abc-8def-1234567890ab/locked.md";

test("phase 4 gotcha radar: recurring error codes, exceptions, gotcha headings/tags and phrases across >= 2 notes", () => {
  const notes = [
    note("a.md", "# Build\nerror TS2304: Cannot find name foo\nTypeError: x is not a function"),
    note("b.md", "Again TS2304 today\nTypeError happened\n## \u9519\u9898 PowerShell quoting\n- outer double quotes break the command\n"),
    note("c.md", "## Gotcha PowerShell quoting\n- outer double quotes break the command\n#gotcha\n"),
    note("d.md", "clean note with nothing unusual and no codes at all"),
    note("e.md", "#gotcha only tag"),
  ];
  const clusters = K.findRecurringGotchas(notes, 2);
  const by = Object.fromEntries(clusters.map((c) => [c.signature, c]));
  assert.deepEqual(by["code:TS2304"].notes, ["a.md", "b.md"]);
  assert.equal(by["code:TS2304"].occurrences, 2);
  assert.deepEqual(by["exc:TypeError"].notes, ["a.md", "b.md"]);
  assert.ok(clusters.some((c) => c.signature.startsWith("phrase:") && c.notes.join() === "b.md,c.md"), "gotcha list item phrase recurs");
  assert.deepEqual(by["tag:gotcha"].notes, ["c.md", "e.md"]);
  assert.ok(!clusters.some((c) => c.notes.includes("d.md")), "clean note not flagged");
  for (const c of clusters) assert.ok(c.notes.length >= 2);
});

test("phase 4 gotcha radar: negatives — single note, repeats inside one note, threshold, exempt and UUID dirs", () => {
  const single = [note("a.md", "TS2304 TS2304 TS2304"), note("b.md", "fine")];
  assert.equal(K.findRecurringGotchas(single, 2).length, 0, "repeats within one note are not cross-note recurrence");
  const three = [note("a.md", "ENOENT"), note("b.md", "ENOENT"), note("c.md", "ENOENT")];
  assert.equal(K.findRecurringGotchas(three, 2)[0].notes.length, 3);
  assert.equal(K.findRecurringGotchas(three, 4).length, 0, "threshold above count yields nothing");
  assert.equal(K.findRecurringGotchas(three, 1)[0].notes.length, 3, "threshold is clamped to >= 2");
  assert.equal(K.findRecurringGotchas([note("drafts/a.md", "ENOENT"), note("b.md", "ENOENT")], 2, ["drafts"]).length, 0, "exempt folder skipped");
  assert.equal(K.findRecurringGotchas([note(UUID, "ENOENT"), note("b.md", "ENOENT") ], 2).length, 1, "directory identity is not a protection rule");
  assert.equal(K.findRecurringGotchas([], 2).length, 0);
});

test("phase 4 similarity: duplicates and near-duplicates produce read-only merge suggestions with score and shared keywords", () => {
  const body = "The webhook secret must be verified before dispatching the receipt to the general manager and the ledger records the hash.";
  const notes = [
    note("x/Webhook receipt.md", body),
    note("y/\ud83e\udde0 webhook-receipt.md", body + " Extra trailing sentence about ledger."),
    note("z/Cooking.md", "Tomatoes, basil and olive oil simmered slowly for a pasta sauce with garlic and pepper flakes tonight."),
  ];
  const res = K.findSimilarNotes(notes, { threshold: 0.6 });
  assert.equal(res.length, 1);
  assert.deepEqual([res[0].a, res[0].b], ["x/Webhook receipt.md", "y/\ud83e\udde0 webhook-receipt.md"]);
  assert.ok(res[0].score >= 0.6 && res[0].score <= 1);
  assert.equal(res[0].titleScore, 1, "emoji and separators normalized away");
  assert.ok(res[0].shared.includes("webhook") || res[0].shared.includes("receipt"));
  const cjk = K.findSimilarNotes([
    note("p.md", "发送脚本必须先清空输入框并验证为空，然后再粘贴正文，避免与草稿拼接导致误发内容。"),
    note("q.md", "发送脚本必须先清空输入框并验证为空，然后再粘贴正文，避免与草稿拼接导致误发。"),
  ], { threshold: 0.7 });
  assert.equal(cjk.length, 1, "CJK bigram overlap detected");
});

test("phase 4 similarity: negatives — unrelated, tiny/empty, threshold, exempt, UUID, deterministic order", () => {
  const notes = [
    note("a.md", "alpha beta gamma delta epsilon zeta eta theta iota kappa lambda mu nu xi omicron"),
    note("b.md", "completely different words about gardening roses tulips daisies soil water sunlight fertilizer"),
    note("tiny1.md", "short"),
    note("tiny2.md", "short"),
    note("empty1.md", ""),
    note("empty2.md", ""),
  ];
  assert.equal(K.findSimilarNotes(notes, { threshold: 0.5 }).length, 0);
  const dup = [note("b.md", "same text ".repeat(20)), note("a.md", "same text ".repeat(20))];
  const r1 = K.findSimilarNotes(dup, { threshold: 0.9 });
  assert.equal(r1.length, 1);
  assert.deepEqual([r1[0].a, r1[0].b], ["a.md", "b.md"]);
  assert.equal(K.findSimilarNotes(dup, { threshold: 1.01 }).length, 0);
  assert.equal(K.findSimilarNotes([note("drafts/a.md", "same text ".repeat(20)), note("b.md", "same text ".repeat(20))], { exempt: ["drafts"] }).length, 0);
  assert.equal(K.findSimilarNotes([note(UUID, "same text ".repeat(20)), note("b.md", "same text ".repeat(20))]).length, 1);
  assert.equal(K.titleSimilarity("Hello World", "hello-world"), 1);
  assert.ok(K.titleSimilarity("Hello World", "Quantum physics") < 0.3);
  assert.equal(K.jaccard(new Set(), new Set()), 0);
});

test("phase 4 reading heat: counts opens, ranks top notes, session co-occurrence suggests links only when unlinked", () => {
  const R = new K.ReadingTracker(10 * 60000);
  let t = 0;
  for (let i = 0; i < 3; i++) {
    R.recordOpen("a.md", t); t += 1000;
    R.recordOpen("b.md", t); t += 1000;
  }
  R.recordOpen("c.md", t);
  assert.equal(R.heatOf("a.md"), 3);
  assert.equal(R.heatOf("b.md"), 3);
  assert.deepEqual(R.topHeat(2).map((x) => x.path), ["a.md", "b.md"]);
  assert.equal(R.heatRatio("a.md"), 1);
  const none = () => false;
  const sug = R.coReadSuggestions(none, 3);
  assert.equal(sug.length, 1);
  // a,b,a,b,a,b: each open after the first co-reads with every earlier distinct note in the session (1+2+2 = 5)
  assert.deepEqual([sug[0].a, sug[0].b, sug[0].count], ["a.md", "b.md", 5]);
  assert.equal(R.coReadSuggestions((a, b) => a === "b.md" && b === "a.md", 3).length, 0, "already linked pair is not suggested");
  assert.equal(R.coReadSuggestions(none, 5).length, 1, "at threshold");
  assert.equal(R.coReadSuggestions(none, 6).length, 0, "below co-occurrence threshold");
});

test("phase 4 reading heat: negatives — session gap splits sessions, consecutive reopen ignored, no implicit path locks, snapshot restore", () => {
  const R = new K.ReadingTracker(60000);
  R.recordOpen("a.md", 0);
  R.recordOpen("a.md", 10);
  R.recordOpen("b.md", 120000);
  R.recordOpen("a.md", 300000);
  assert.equal(R.coReadSuggestions(() => false, 1).length, 0, "opens separated by gaps are different sessions");
  R.recordOpen(UUID, 300100);
  assert.equal(R.heatOf(UUID), 1);
  const snap = R.snapshot();
  const R2 = new K.ReadingTracker();
  R2.restore(snap);
  assert.equal(R2.heatOf("a.md"), R.heatOf("a.md"));
  R2.restore(undefined);
  assert.equal(R2.topHeat().length, 3);
  assert.equal(new K.ReadingTracker().heatRatio("x.md"), 0);
  const colors = [K.heatColor(0.1), K.heatColor(0.5), K.heatColor(0.9)];
  assert.equal(new Set(colors).size, 3);
});

test("phase 4 center: recurring gotchas and high-similarity duplicates flow into alerts and overview, with toggles", () => {
  const inp = {
    gotchas: [
      { signature: "code:TS2304", label: "TS2304", notes: ["a.md", "b.md"], occurrences: 2 },
      { signature: "exc:TypeError", label: "TypeError", notes: ["a.md", "b.md", "c.md"], occurrences: 3 },
    ],
    similar: [
      { a: "x.md", b: "y.md", score: 0.93 },
      { a: "p.md", b: "q.md", score: 0.75 },
    ],
  };
  const all = C.collectAlerts(inp, {}, NOW);
  const keys = all.map((a) => a.key);
  assert.ok(keys.includes("gotcha:code:TS2304"));
  assert.equal(all.find((a) => a.key === "gotcha:exc:TypeError").severity, "warn");
  assert.equal(all.find((a) => a.key === "gotcha:code:TS2304").severity, "info");
  assert.ok(keys.includes("duplicate:x.md|y.md"));
  assert.ok(!keys.includes("duplicate:p.md|q.md"), "only high-similarity pairs alert");
  assert.ok(!C.collectAlerts(inp, { phase4IncludeGotcha: false }, NOW).some((a) => a.source === "gotcha"));
  assert.ok(!C.collectAlerts(inp, { phase4IncludeSimilar: false }, NOW).some((a) => a.source === "duplicate"));
  assert.equal(C.collectAlerts(inp, { phase4Enabled: false }, NOW).length, 0);
  const ov = C.buildOverview(inp);
  assert.equal(ov.gotchaClusters, 2);
  assert.equal(ov.similarPairs, 2);
  assert.equal(C.buildOverview({}).gotchaClusters, 0);
});

test("phase 4 insights: wiring, settings, toggles, read-only, browser bundle, phase 3 docker dedupe", async () => {
  const rd = (f) => fs.readFileSync(path.join(root, f), "utf8");
  const ov = rd("src/nativeGraphOverlay.ts");
  assert.ok(ov.includes("this.renderPhase4InsightsSection();"));
  assert.ok(ov.includes("this.renderPhase4InsightMarkers(this.ctx, coords);"));
  assert.ok(ov.includes("if (resolved) this.phase4i?.recordOpen(resolved);"));
  assert.ok(ov.includes("gotchas: this.manager.phase4i"));
  const st = rd("src/settings.ts");
  for (const k of ["phase4GotchaRadar", "phase4GotchaMinNotes", "phase4SimilarNotes", "phase4SimilarThreshold", "phase4ReadingHeat", "phase4CoReadMin", "phase4IncludeGotcha", "phase4IncludeSimilar"]) assert.ok(st.includes(k), k);
  const T = await load("src/types.ts");
  assert.equal(T.DEFAULT_SETTINGS.phase4GotchaMinNotes, 2);
  assert.equal(T.DEFAULT_SETTINGS.phase4GotchaRadar, true);
  assert.equal(T.DEFAULT_SETTINGS.phase4SimilarNotes, true);
  assert.equal(T.DEFAULT_SETTINGS.phase4ReadingHeat, true);
  assert.equal(T.DEFAULT_SETTINGS.phase4CoReadMin, 3);
  for (const f of ["src/phase4Insights.ts", "src/phase4InsightsRuntime.ts"]) {
    const code = rd(f);
    assert.ok(!/from\s+["']node:/.test(code), f);
    assert.ok(!/writeFile|appendFile|vault\.modify|vault\.delete|processFrontMatter|requestUrl|fetch\(|rename\(/.test(code), f + " read-only");
  }
  const B = await load("src/phase4InsightsRuntime.ts", "browser");
  assert.equal(typeof B.Phase4InsightsRuntime, "function");
  const p3 = rd("src/phase3Runtime.ts");
  assert.equal((p3.match(/"docker", \["ps"/g) || []).length, 1, "docker ps called from one branch only");
  const css = rd("styles.css");
  assert.ok(css.includes("Phase 4: knowledge evolution & smart insights"));
});

test("R08 typed alert priorities include exact thresholds, dedupe and process severity",()=>{
  const gotchas=[2,3].map(n=>({label:"Error "+n,signature:"sig"+n,notes:Array(n).fill("A.md")}));
  const sessions=new Map([["actor",{state:"waiting",isStalled:true,isError:true,bot:{name:"actor"},processLabel:"process"}]]);
  const radar={available:true,tests:{fail:1,buildOk:false,passRate:20},ports:[],resources:{},resourceVerdict:{}};
  const platform=[{id:"process",name:"proc",kind:"process",status:"alert",detail:"test"}];
  const pairs=[0.84999,0.85,0.85].map(score=>({a:"a",b:"b",score}));
  const result=C.collectAlerts({sessions,radar,platform,gotchas,similar:pairs},{},42);
  assert.deepEqual(result.map(x=>[x.code,x.severity]),[["error","alert"],["buildFailed","alert"],["gotcha","warn"],["process","warn"],["duplicate","info"],["gotcha","info"]]);
  assert.equal(result[0].detail,"");
});
test("R08 repeated signatures: unique file membership, duplicate inputs and stable order",()=>{
  const note=p=>({path:p,basename:p,content:"TS2000 TS1000 TS1000",links:[]});
  const items=K.findRecurringGotchas(["B","A","A","old/C"].map(note),2,["old"]);
  assert.deepEqual(items.map(i=>[i.signature,i.occurrences,i.notes]),[
    ["code:TS1000",3,["A","B"]],["code:TS2000",3,["A","B"]]
  ]);
  assert.equal(K.findRecurringGotchas([note("A"),note("A")],2).length,0);
});
test("R08 reading session keeps exactly fifty recent opens, gap boundary, reverse links and pairing order",()=>{
  const book=new K.ReadingTracker(10);
  for(let i=0;i<51;i++)book.recordOpen("n"+i,i*10);
  book.recordOpen("n50",501);book.recordOpen("🧭.md",511);
  const paired=book.coReadSuggestions((x,y)=>x==="🧭.md"&&y==="n2",1,5000).filter(x=>x.b==="🧭.md");
  assert.equal(paired.length,49);assert.ok(!paired.find(p=>p.a==="n0"||p.a==="n2"));
  assert.equal(book.heatOf("n50"),2);
  assert.equal(book.coReadSuggestions(()=>false,1,3).length,3);
  book.recordOpen("gap",522);assert.equal(book.coReadSuggestions(()=>false,1,5000).some(p=>p.a==="gap"||p.b==="gap"),false);
  assert.deepEqual(Object.keys(book.snapshot()),["heat"]);
});
