globalThis.window = globalThis;
import test from "node:test";
import assert from "node:assert/strict";
import path from "node:path";
import fs from "node:fs";
import os from "node:os";
import net from "node:net";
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

const R = await load("src/phase3Radar.ts");
const RT = await load("src/phase3Runtime.ts");

test("phase 3: port list parsing", () => {
  assert.deepEqual(R.parsePortList(["18923:events", "3000", "bad", "70000", " 8080 = web "]), [
    { port: 18923, label: "events" }, { port: 3000, label: "3000" }, { port: 8080, label: "web" },
  ]);
});

test("phase 3: git status porcelain summary", () => {
  const g = R.parseGitStatus("## main...origin/main\n M src/a.ts\nM  src/b.ts\n?? new.md\nMM both.ts\n");
  assert.equal(g.branch, "main");
  assert.equal(g.dirty, 4);
  assert.equal(g.untracked, 1);
  assert.equal(g.staged, 2);
  assert.equal(g.unstaged, 2);
  assert.equal(R.parseGitStatus("## main\n").dirty, 0);
});

test("phase 3: build/test pass-rate parsing and severity", () => {
  const a = R.parseTestSummary("ℹ tests 91\n# tests 91\n# pass 91\n# fail 0\n");
  assert.equal(a.tests, 91);
  assert.equal(a.passRate, 100);
  assert.equal(R.testSeverity(a), "ok");
  const b = R.parseTestSummary("# tests 10\n# pass 8\n# fail 2\n");
  assert.equal(b.passRate, 80);
  assert.equal(R.testSeverity(b), "alert");
  const c = R.parseTestSummary("Phase 2 verified 91/91 PASS");
  assert.equal(c.passRate, 100);
  const d = R.parseTestSummary("src/x.ts(1,1): error TS2304: Cannot find name");
  assert.equal(d.buildOk, false);
  assert.equal(R.testSeverity(d), "alert");
  assert.equal(R.testSeverity(null), "unknown");
});

test("phase 3: CPU / memory / disk thresholds incl. low-disk alert", () => {
  const ok = R.judgeResources({ cpuPct: 20, memPct: 50, diskFreePct: 40, diskFreeGb: 100 }, {});
  assert.equal(ok.worst, "ok");
  const warn = R.judgeResources({ cpuPct: 90, memPct: 50, diskFreePct: 10, diskFreeGb: 5 }, {});
  assert.equal(warn.cpu, "warn");
  assert.equal(warn.disk, "warn");
  const alert = R.judgeResources({ cpuPct: 10, memPct: 10, diskFreePct: 3, diskFreeGb: 1 }, {});
  assert.equal(alert.disk, "alert");
  assert.equal(alert.worst, "alert");
  const custom = R.judgeResources({ cpuPct: null, memPct: null, diskFreePct: 18, diskFreeGb: 1 }, { phase3DiskWarnFreePct: 20 });
  assert.equal(custom.disk, "warn");
  assert.equal(custom.cpu, "unknown");
  assert.equal(R.cpuPercentBetween(null, { idle: 1, total: 2 }), null);
  assert.equal(R.cpuPercentBetween({ idle: 100, total: 200 }, { idle: 150, total: 300 }), 50);
});

test("phase 3: hot-directory diff reports new/updated after baseline", () => {
  const m = (entries) => new Map(entries.map((e) => [e.path, e]));
  const base = m([{ path: "a", mtimeMs: 1, size: 1 }]);
  assert.deepEqual(R.diffHotSnapshot(null, base, 10), []);
  const next = m([{ path: "a", mtimeMs: 2, size: 1 }, { path: "b", mtimeMs: 1, size: 3 }]);
  const d = R.diffHotSnapshot(base, next, 20);
  assert.deepEqual(d.map((x) => [x.path, x.kind]).sort(), [["a", "updated"], ["b", "new"]]);
});

test("phase 3: GitHub snapshot avatar (PR / Issue / CI / Release)", () => {
  const ok = R.parseGithubSnapshot(JSON.stringify({ repo: "jerry/pulse", pullRequests: [1, 2], issues: 3, ci: "success", release: "v0.14.1" }));
  assert.equal(ok.id, "github:jerry/pulse");
  assert.equal(ok.status, "active");
  assert.match(ok.detail, /PR 2/);
  assert.match(ok.detail, /Issue 3/);
  assert.match(ok.detail, /v0\.14\.1/);
  const bad = R.parseGithubSnapshot(JSON.stringify({ ci: "failure" }));
  assert.equal(bad.status, "alert");
  const idle = R.parseGithubSnapshot(JSON.stringify({ pullRequests: [], issues: [] }));
  assert.equal(idle.status, "dormant");
  assert.equal(R.parseGithubSnapshot("not json"), null);
});

test("phase 3: multi-host online/offline heartbeat and version badge", () => {
  const now = 1_000_000_000;
  const hosts = R.parseHostsSnapshot(JSON.stringify({ hosts: [
    { name: "win-jerry", online: true, version: "0.14.1", lastSeen: now - 1000 },
    { name: "mac-old", lastSeen: now - 600000 },
    { name: "linux-off", online: false, version: "v1" },
  ] }), now, 120);
  assert.equal(hosts.length, 3);
  assert.equal(hosts[0].status, "active");
  assert.equal(hosts[0].badge, "v0.14.1");
  assert.equal(hosts[1].status, "dormant", "stale heartbeat is offline");
  assert.equal(hosts[2].status, "dormant");
  assert.equal(hosts[2].id, "host:linux-off");
});

test("phase 3: running software / docker process avatars", () => {
  const list = ['"MyApp.exe","1234"', "node mytool server", "docker redis redis:7"];
  const p = R.matchProcesses(["MyApp", "MyTool", "docker:redis", "MissingApp"], list);
  assert.deepEqual(p.map((x) => x.status), ["active", "active", "active", "alert"]);
  assert.equal(p[3].health, 0);
  const unknown = R.matchProcesses(["MyApp"], null);
  assert.equal(unknown[0].badge, "?");
});

test("phase 3: channel events keep only channel/kind/count/ts (no message bodies)", () => {
  const ev = R.parseChannelEvents(JSON.stringify([
    { channel: "Gmail", kind: "invoice", count: 2, ts: 5000, body: "SECRET BODY", subject: "private" },
    { channel: "Gmail", kind: "reply", ts: 6000 },
    { channel: "Slack", kind: "mention", ts: -100000 },
  ]));
  assert.equal(ev.length, 3);
  for (const e of ev) assert.deepEqual(Object.keys(e).sort(), ["channel", "count", "kind", "ts"]);
  assert.ok(!JSON.stringify(ev).includes("SECRET"));
  const av = R.channelAvatars(ev, 7000, 60000);
  const gmail = av.find((a) => a.id === "channel:Gmail");
  assert.equal(gmail.badge, "3");
  assert.equal(gmail.status, "active");
  assert.equal(av.find((a) => a.id === "channel:Slack").status, "dormant");
});

test("phase 3: toggles and master switch", () => {
  assert.equal(R.phase3On({}, "phase3PortMonitor"), true);
  assert.equal(R.phase3On({ phase3PortMonitor: false }, "phase3PortMonitor"), false);
  assert.equal(R.phase3On({ phase3Enabled: false }, "phase3GithubAvatar"), false);
  for (const k of [...R.PHASE3_MONITOR_KEYS, ...R.PHASE3_AVATAR_KEYS]) assert.equal(typeof k, "string");
  assert.equal(R.PHASE3_MONITOR_KEYS.length, 4);
  assert.equal(R.PHASE3_AVATAR_KEYS.length, 4);
});

test("phase 3: avatars join Phase 2 groups (devices / external / local tools)", async () => {
  const E = await load("src/phase2Ecosystem.ts");
  assert.equal(E.classifyActorSource({ id: "github:x" }), "github");
  assert.equal(E.groupOfSource("github"), "external");
  assert.equal(E.groupOfSource("channel"), "external");
  assert.equal(E.groupOfSource("host"), "devices");
  assert.equal(E.groupOfSource("process"), "localTools");
  assert.equal(E.sourceVisible({ id: "host:win" }, { phase2Sources: { host: false } }), false);
  const layout = E.layoutGroups([
    { id: "host:a", source: "host", status: "dormant" },
    { id: "github:r", source: "github", status: "alert" },
    { id: "process:p", source: "process", status: "active" },
  ], {}, true);
  assert.deepEqual(layout.map((g) => g.group), ["localTools", "external", "devices"]);
  assert.equal(layout[2].collapsedCount, 1, "dormant host collapses");
});

test("phase 3 runtime: real local probes (port heartbeat, git status, hot dir, disk) read-only", async () => {
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), "p3-"));
  const hot = path.join(tmp, "hot");
  fs.mkdirSync(hot);
  fs.writeFileSync(path.join(hot, "a.txt"), "1");
  const summary = path.join(tmp, "summary.txt");
  fs.writeFileSync(summary, "# tests 4\n# pass 4\n# fail 0\n");
  const gh = path.join(tmp, "gh.json");
  fs.writeFileSync(gh, JSON.stringify({ repo: "r", ci: "success", pullRequests: 1 }));
  const hosts = path.join(tmp, "hosts.json");
  fs.writeFileSync(hosts, JSON.stringify([{ name: "box", online: true, version: "1.0" }]));
  const chan = path.join(tmp, "chan.json");
  fs.writeFileSync(chan, JSON.stringify([{ channel: "Mail", kind: "key", body: "private" }]));
  const server = net.createServer();
  await new Promise((r) => server.listen(0, "127.0.0.1", r));
  const openPort = server.address().port;
  const closed = net.createServer();
  await new Promise((r) => closed.listen(0, "127.0.0.1", r));
  const closedPort = closed.address().port;
  await new Promise((r) => closed.close(r));
  const settings = {
    phase3Ports: [openPort + ":open", closedPort + ":closed"],
    phase3GitTracker: true, phase3RepoPath: root, phase3TestSummaryFile: summary,
    phase3DiskPath: tmp, phase3HotDirs: [hot],
    phase3GithubSnapshotFile: gh, phase3HostsFile: hosts, phase3ChannelEventsFile: chan,
    phase3Processes: ["node"],
  };
  const before = fs.readdirSync(tmp).sort().join(",");
  const rt = new RT.Phase3Runtime(() => settings, () => {});
  let snap = await rt.poll();
  assert.equal(snap.available, true);
  assert.equal(snap.ports.find((p) => p.label === "open").up, true);
  assert.equal(snap.ports.find((p) => p.label === "closed").up, false);
  assert.ok(snap.git && typeof snap.git.dirty === "number" && snap.git.dirty > 0, "repo has uncommitted changes");
  assert.equal(snap.tests.passRate, 100);
  assert.ok(snap.resources.diskFreePct > 0 && snap.resources.diskFreePct <= 100);
  assert.ok(snap.resources.memPct > 0);
  assert.equal(snap.hotChanges.length, 0, "baseline");
  fs.writeFileSync(path.join(hot, "b.txt"), "2");
  fs.writeFileSync(path.join(hot, "a.txt"), "changed");
  snap = await rt.poll();
  assert.deepEqual(snap.hotChanges.map((c) => [path.basename(c.path), c.kind]).sort(), [["a.txt", "updated"], ["b.txt", "new"]]);
  const ids = snap.avatars.map((a) => a.id);
  assert.ok(ids.includes("github:r"));
  assert.ok(ids.includes("host:box"));
  assert.ok(ids.includes("process:node"));
  assert.ok(ids.includes("channel:Mail"));
  assert.equal(snap.avatars.find((a) => a.id === "process:node").status, "active");
  assert.equal(fs.readdirSync(tmp).sort().join(","), before, "runtime writes nothing");
  settings.phase3Enabled = false;
  snap = await rt.poll();
  assert.equal(snap.avatars.length, 0);
  assert.equal(snap.ports.length, 0);
  rt.stop();
  await new Promise((r) => server.close(r));
  fs.rmSync(tmp, { recursive: true, force: true });
});

test("phase 3: browser bundles have no static node:* imports", async () => {
  for (const f of ["src/phase3Radar.ts", "src/phase3Runtime.ts"]) {
    const src = fs.readFileSync(path.join(root, f), "utf8");
    assert.ok(!/^\s*import\s+(?!type\b)[^;]*from\s+["']node:/m.test(src), f + " static node import");
    assert.ok(!/^\s*import\s+["']node:/m.test(src), f);
  }
  const B = await load("src/phase3Runtime.ts", "browser");
  assert.equal(typeof B.Phase3Runtime, "function");
  const rt = new B.Phase3Runtime(() => ({}), () => {});
  rt.stop();
});

test("phase 3 i18n: 8 locales, identical keys, no empty values, no Traditional Chinese", async () => {
  const I = await load("src/featureI18n.ts");
  const map = I.getPhase3Map();
  const langs = ["zh", "en", "ja", "ko", "de", "fr", "es", "pt"];
  assert.deepEqual(Object.keys(map).sort(), [...langs].sort());
  const keys = Object.keys(map.zh).sort();
  const trad = /[們這個來時會說後發現開關設檢與為體點無圖書寫標記記錄應該從將還進過這樣種條問題選擇顯請讓給並於實際東車門長學國語龍鳳萬專業絲]/;
  for (const l of langs) {
    assert.deepEqual(Object.keys(map[l]).sort(), keys, l + " key parity");
    for (const k of keys) {
      const v = map[l][k];
      const s = typeof v === "function" ? v(3) : v;
      assert.ok(typeof s === "string" && s.trim().length > 0, l + "." + k);
      if (typeof v === "function") assert.ok(s.includes("3"), l + "." + k + " keeps placeholder");
      if (l === "zh") assert.ok(!trad.test(s), "Traditional char in zh." + k + ": " + s);
    }
  }
  const T = await load("src/types.ts");
  assert.equal(T.DEFAULT_SETTINGS.language, "zh");
  assert.equal(I.getPhase3Strings("zh").radarSection, map.zh.radarSection);
  const p2 = I.getPhase2Map();
  for (const l of langs) for (const k of ["s_github", "s_host", "s_process", "s_channel"]) assert.ok(p2[l][k], l + "." + k);
});

test("phase 3: wiring, version 0.16.0, zero purple, npm test wiring", () => {
  const rd = (f) => fs.readFileSync(path.join(root, f), "utf8");
  assert.ok(rd("src/nativeGraphOverlay.ts").includes("renderPhase3RadarSection"));
  assert.ok(rd("src/nativeGraphOverlay.ts").includes("getPhase3Avatars"));
  assert.ok(rd("src/dockPanel.ts").includes("t1p-p3-badge"));
  assert.ok(rd("src/dockPanel.ts").includes("t1p-p3-health"));
  const st = rd("src/settings.ts");
  for (const k of ["phase3Enabled", "phase3PortMonitor", "phase3GitTracker", "phase3ResourceRadar", "phase3HotDirWatcher", "phase3GithubAvatar", "phase3HostAvatars", "phase3ProcessAvatars", "phase3ChannelAvatars", "phase3DiskWarnFreePct", "phase3CpuWarnPct", "phase3MemWarnPct"]) assert.ok(st.includes(k), k);
  assert.equal(JSON.parse(rd("manifest.json")).version, "0.16.0");
  const css = rd("styles.css");
  const p3 = css.slice(css.indexOf("Phase 3: local engineering radar"));
  assert.ok(p3.length > 100);
  const purple = /purple|violet|rebeccapurple|\b(?:medium|blue|dark)?orchid\b|#(?:a855f7|9333ea|8b5cf6|7c3aed|6d28d9|5b21b6|4c1d95|c026d3|d946ef|a78bfa|7e22ce|6b21a8|581c87|c084fc|d8b4fe|e9d5ff|a21caf|86198f|701a75)\b|rgba?\(\s*(?:1[2-6][0-9]|168)\s*,\s*(?:[0-9]|[1-9][0-9]|1[0-1][0-9])\s*,\s*(?:2[0-2][0-9]|23[0-9]|24[0-9])\s*[,)]|hsla?\(\s*2[6-9][0-9]\b/i;
  assert.ok(purple.test("#8b5cf6") && purple.test("rgba(139, 92, 246, .5)"), "guard itself works");
  assert.ok(!purple.test(p3.replace(/zero purple/g, "")), "no purple in phase 3 css");
  assert.ok(!purple.test(rd("src/phase3Radar.ts") + rd("src/phase3Runtime.ts")), "no purple in phase 3 code");
  assert.ok(!p3.includes("!important"));
  for (const m of p3.matchAll(/z-index:\s*(\d+)/g)) assert.ok(["10", "20", "40", "60"].includes(m[1]), "z-index " + m[1]);
  for (const f of ["src/phase3Radar.ts", "src/phase3Runtime.ts"]) {
    assert.ok(!/\b(writeFile|appendFile|unlink|rmSync|mkdir)\w*\s*\(/.test(rd(f)), f + " performs no writes");
    assert.ok(!/https?:\/\//.test(rd(f)), f + " no network endpoints");
  }
  assert.ok(JSON.parse(rd("package.json")).scripts.test.includes("tests/phase3.test.mjs"));
});
