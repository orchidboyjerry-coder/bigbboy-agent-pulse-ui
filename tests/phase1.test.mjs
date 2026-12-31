globalThis.window = globalThis;
import test from "node:test";
import assert from "node:assert/strict";
import path from "node:path";
import fs from "node:fs";
import os from "node:os";
import esbuild from "esbuild";

import { fileURLToPath } from "node:url";
const root = fileURLToPath(new URL("..", import.meta.url));

async function load(entry) {
  const res = await esbuild.build({
    entryPoints: [path.join(root, entry)],
    bundle: true, write: false, format: "esm", platform: "node",
    external: ["obsidian"],
    alias: { obsidian: path.join(root, "tests/fixtures/obsidian-stub.js") },
  });
  return import("data:text/javascript;base64," + Buffer.from(res.outputFiles[0].text, "utf8").toString("base64"));
}

const NOW = new Date(2026, 11, 27, 12).getTime();
const DAY = 86400000;
const ALL = { brokenLinks: true, brokenAttachments: true, orphans: true, emptyNotes: true, yaml: true, duplicates: true, staleOverdue: true, secrets: true, protectedGuard: true, syncConflicts: true };

function note(p, content, extra = {}) {
  const base = p.split("/").pop().replace(/\.md$/, "");
  return { path: p, basename: base, mtime: NOW - DAY, size: Buffer.byteLength(content), content, resolvedOut: [], unresolved: [], frontmatter: null, ...extra };
}
function opts(extra = {}) {
  return { enabled: { ...ALL }, now: NOW, staleDays: 30, requiredFrontmatterKeys: [], protectedPaths: [], allFilePaths: [], exemptFolders: [], ...extra };
}
async function scan(notes, o = opts(), all = notes.map((n) => n.path)) {
  const H = await load("src/vaultHealth.ts");
  o.allFilePaths = all;
  const idx = H.buildVaultIndex(notes, all);
  const out = [];
  for (const n of notes) out.push(...H.inspectNote(n, idx, o));
  return out;
}
const checks = (fs2) => fs2.map((f) => f.check + ":" + f.rule);

test("broken wikilinks and dead attachments are separated", async () => {
  const n = note("a.md", "[[Missing]] ![[gone.png]] ![[ok.png]]", { unresolved: ["Missing", "gone.png", "ok.png"] });
  const r = await scan([n], opts(), ["a.md", "img/ok.png"]);
  assert.deepEqual(checks(r).sort(), ["brokenAttachments:missing-attachment", "brokenLinks:broken-wikilink"]);
});

test("orphan, empty shell, duplicate basenames, sync conflict copies", async () => {
  const notes = [
    note("lonely.md", "alone"),
    note("empty.md", "   \n"),
    note("x/Dup.md", "[[lonely]]", { resolvedOut: ["lonely.md"] }),
    note("y/dup.md", "text [[x]]"),
    note("z/Plan (conflicted copy 2026).md", "c"),
    note("z/Plan.sync-conflict-20261201.md", "c"),
  ];
  const r = await scan(notes);
  const by = (p) => checks(r.filter((f) => f.path === p));
  assert.ok(by("empty.md").includes("emptyNotes:empty-note"));
  assert.ok(by("x/Dup.md").includes("duplicates:duplicate-basename"));
  assert.ok(by("y/dup.md").includes("duplicates:duplicate-basename"));
  assert.ok(by("z/Plan (conflicted copy 2026).md").includes("syncConflicts:sync-conflict-copy"));
  assert.ok(by("z/Plan.sync-conflict-20261201.md").includes("syncConflicts:sync-conflict-copy"));
  assert.ok(by("y/dup.md").includes("orphans:orphan-note"));
  assert.ok(!by("lonely.md").includes("orphans:orphan-note"), "lonely has incoming link");
});

test("broken YAML: unclosed, tab indent, duplicate key, unclosed quote, missing required key", async () => {
  const H = await load("src/vaultHealth.ts");
  const cases = {
    "u.md": "---\ntitle: a\nbody",
    "t.md": "---\ntitle: a\n\tbad: 1\n---\n",
    "d.md": "---\na: 1\na: 2\n---\n",
    "q.md": "---\ntitle: \"open\n---\n",
  };
  const notes = Object.entries(cases).map(([p, c]) => note(p, c, { resolvedOut: ["u.md"] }));
  const r = await scan(notes);
  for (const p of Object.keys(cases)) assert.ok(r.some((f) => f.path === p && f.check === "yaml"), p + " flagged");
  assert.equal(H.validateYamlSyntax("title: ok\ntags:\n  - a\n"), null);
  const m = await scan([note("m.md", "---\ntitle: x\n---\nbody", { resolvedOut: ["u.md"] })], opts({ requiredFrontmatterKeys: ["record_id"] }));
  assert.ok(m.some((f) => f.rule === "yaml-missing-required-key" && f.detail === "record_id"));
});

test("stale active notes and overdue TODO with due:/deadline:", async () => {
  const notes = [
    note("s.md", "---\nstatus: active\n---\nx [[a]]", { mtime: NOW - 45 * DAY, frontmatter: { status: "active" }, resolvedOut: ["a.md"] }),
    note("fresh.md", "---\nstatus: active\n---\nx", { mtime: NOW - 2 * DAY, frontmatter: { status: "active" }, resolvedOut: ["a.md"] }),
    note("t.md", "- [ ] pay due: 2026-12-01\n- [x] done deadline: 2020-01-01\n- [ ] later due: 2099-01-01\n- [ ] dl deadline: 2026-12-20", { resolvedOut: ["a.md"] }),
  ];
  const r = await scan(notes);
  assert.ok(r.some((f) => f.path === "s.md" && f.rule === "stale-active-note"));
  assert.ok(!r.some((f) => f.path === "fresh.md" && f.rule === "stale-active-note"));
  const od = r.find((f) => f.path === "t.md" && f.rule === "overdue-todo");
  assert.ok(od);
  assert.equal(od.count, 2);
});

test("secret detection flags rule names only and never leaks the value", async () => {
  const secret = "sk-" + "A1b2C3d4E5f6G7h8I9j0K1L2";
  const gh = "ghp_" + "abcdefghijklmnopqrstuvwxyz0123456789";
  const xai = "xai-" + "abcdefghijklmnopqrstuvwxyz";
  const g = "AIza" + "SyA1234567890abcdefghijklmnopqrstuv";
  const pk = "-----BEGIN PRIVATE KEY-----\nabc\n-----END PRIVATE KEY-----";
  const content = [secret, gh, xai, g, pk].join("\n") + "\n[[a]]";
  const r = await scan([note("leak.md", content, { resolvedOut: ["a.md"] })]);
  const sec = r.filter((f) => f.check === "secrets");
  assert.equal(sec.length, 5);
  assert.ok(sec.every((f) => f.severity === "alert"));
  const dump = JSON.stringify(r);
  for (const s of [secret, gh, xai, g, "abc"]) assert.ok(!dump.includes(s), "secret value must not appear");
});

test("protected directory guard flags modified and newly created protected files", async () => {
  const baseline = new Map([["locked/a.md", "100:10"]]);
  const notes = [
    note("locked/a.md", "x [[b]]", { mtime: 200, size: 10, resolvedOut: ["b.md"] }),
    note("locked/new.md", "x [[b]]", { resolvedOut: ["b.md"] }),
    note("open/c.md", "x [[b]]", { resolvedOut: ["b.md"] }),
  ];
  const r = await scan(notes, opts({ protectedPaths: ["locked"], protectedBaseline: baseline }));
  assert.ok(r.some((f) => f.path === "locked/a.md" && f.rule === "protected-path-modified" && f.severity === "alert"));
  assert.ok(r.some((f) => f.path === "locked/new.md" && f.rule === "protected-path-created"));
  assert.ok(!r.some((f) => f.path === "open/c.md" && f.check === "protectedGuard"));
});

test("each check can be disabled individually; presets", async () => {
  const H = await load("src/vaultHealth.ts");
  const off = { ...ALL, emptyNotes: false };
  const r = await scan([note("e.md", "")], opts({ enabled: off }));
  assert.ok(!r.some((f) => f.check === "emptyNotes"));
  assert.equal(Object.values(H.presetChecks("full")).filter(Boolean).length, 10);
  assert.equal(H.presetChecks("minimal").orphans, false);
  assert.equal(H.effectiveHealthChecks({ phase1Preset: "minimal", healthChecks: { orphans: true } }).orphans, true);
});

test("multi-agent watcher parses Claude/Gemini JSONL and Aider history", async () => {
  const W = await load("src/localCodingAgentWatcher.ts");
  const claude = JSON.stringify({ type: "assistant", message: { content: [{ type: "tool_use", name: "Edit", input: { file_path: "brain/note.md" } }] } });
  const p = W.parseAgentLine("claude", claude);
  assert.equal(p.mode, "write");
  assert.ok(p.text.includes("note.md"));
  const rd = W.parseAgentLine("gemini", JSON.stringify({ type: "tool", name: "read_file", args: { path: "a.md" } }));
  assert.equal(rd.mode, "read");
  const aid = W.parseAgentLine("aider", "> Applied edit to docs/x.md");
  assert.equal(aid.mode, "write");
  assert.equal(W.parseAgentLine("cursor", ""), null);
  assert.equal(W.LOCAL_AGENT_IDS.length, 8);
});

test("multi-agent watcher: missing directories are silent; tails new lines only", async () => {
  const W = await load("src/localCodingAgentWatcher.ts");
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), "p1agent-"));
  const dir = path.join(tmp, "claude");
  fs.mkdirSync(dir);
  const file = path.join(dir, "s.jsonl");
  fs.writeFileSync(file, JSON.stringify({ name: "Edit", file_path: "old.md" }) + "\n");
  const signals = [];
  const app = { vault: { getMarkdownFiles: () => [{ path: "notes/target.md" }], adapter: { getBasePath: () => "" } } };
  const w = new W.LocalCodingAgentWatcher(app, (sig, agent) => signals.push({ sig, agent }));
  const dirs = { claude: dir, cursor: path.join(tmp, "missing"), windsurf: path.join(tmp, "missing2") };
  w.configure({ enabled: { codex: false, claude: true, cursor: true, windsurf: true, aider: false, gemini: false, opencode: false, copilot: false }, dirs });
  await w.scan();
  assert.equal(signals.length, 0, "existing content at start is not replayed");
  fs.appendFileSync(file, JSON.stringify({ type: "assistant", message: { content: [{ type: "tool_use", name: "Write", input: { file_path: "notes/target.md" } }] } }) + "\n");
  await w.scan();
  w.stop();
  assert.equal(signals.length, 1);
  assert.equal(signals[0].agent, "claude");
  assert.equal(signals[0].sig.state, "writing");
  assert.deepEqual(signals[0].sig.targets.map((t) => t.query), ["notes/target.md"]);
  fs.rmSync(tmp, { recursive: true, force: true });
});

test("concurrent write-conflict detection", async () => {
  const D = await load("src/dualCoreSynergy.ts");
  const tr = new D.WriteConflictTracker();
  const t0 = 1_000_000;
  assert.equal(tr.record("n.md", { actorId: "avatar:a", actorName: "A", kind: "avatar", ts: t0 }, 15000), null);
  assert.equal(tr.record("n.md", { actorId: "avatar:a", actorName: "A", kind: "avatar", ts: t0 + 1000 }, 15000), null, "same actor is not a conflict");
  const c = tr.record("n.md", { actorId: "agent:codex", actorName: "Codex", kind: "agent", ts: t0 + 5000 }, 15000);
  assert.ok(c);
  assert.deepEqual(c.actors.map((a) => a.id).sort(), ["agent:codex", "avatar:a"]);
  assert.equal(tr.record("m.md", { actorId: "avatar:a", actorName: "A", kind: "avatar", ts: t0 }, 15000), null);
  assert.equal(tr.record("m.md", { actorId: "avatar:b", actorName: "B", kind: "avatar", ts: t0 + 20000 }, 15000), null, "outside window");
  assert.deepEqual(tr.activeConflictPaths(t0 + 6000), ["n.md"]);
  const hint = D.buildIssueDispatchHint("n.md", ["Broken link (x)"]);
  assert.ok(hint.includes("[[n]]") && hint.includes("Broken link"));
});

test("debounced post-edit queue coalesces repeated writes", async () => {
  const D = await load("src/dualCoreSynergy.ts");
  const runs = [];
  const timers = new Map();
  let id = 0;
  const q = new D.DebouncedNoteQueue(10, (p) => runs.push(p), (fn) => { timers.set(++id, fn); return id; }, (i) => timers.delete(i));
  q.schedule("a.md");
  q.schedule("a.md");
  assert.equal(q.size(), 1);
  assert.equal(timers.size, 1);
  for (const fn of [...timers.values()]) fn();
  assert.deepEqual(runs, [["a.md"]]);
});

test("phase 1 i18n: 8 locales, identical keys, no empty values, no Traditional Chinese", async () => {
  const I = await load("src/featureI18n.ts");
  const map = I.getPhase1Map();
  const langs = ["zh", "en", "ja", "ko", "de", "fr", "es", "pt"];
  assert.deepEqual(Object.keys(map).sort(), [...langs].sort());
  const keys = Object.keys(map.zh).sort();
  const trad = /[們這個來時會說後發現開關設檢與為體點無圖書寫標記錄應該從將還進過這樣種條問題選擇顯請讓給並於實際東車門開關長學國語龍鳳萬與專業東絲]/;
  for (const l of langs) {
    assert.deepEqual(Object.keys(map[l]).sort(), keys, l + " key parity");
    for (const k of keys) {
      const v = map[l][k];
      const s = typeof v === "function" ? v(2, 3) + v("X", "Y") : v;
      assert.ok(typeof s === "string" && s.trim().length > 0, l + "." + k);
      if (l === "zh") assert.ok(!trad.test(s), "Traditional char in zh." + k + ": " + s);
    }
  }
  assert.notEqual(map.en.secTitle, map.zh.secTitle);
});

test("R07 post-edit reads one body and uses all incoming links and duplicate names",async()=>{
  const {Phase1Runtime}=await load("src/phase1Runtime.ts");
  const files=Array.from({length:512},(_,i)=>({path:"F"+i+"/doc.md",basename:"doc",stat:{mtime:NOW,size:32}}));
  const reads=[],target=files[1],source=files[500];
  const vault={
    getMarkdownFiles:()=>files,getFiles:()=>files,
    getAbstractFileByPath:path=>files.find(p=>p.path===path),
    cachedRead:async f=>{reads.push(f.path);return "Synthetic note";}
  };
  const mc={resolvedLinks:{[source.path]:{[target.path]:1}},unresolvedLinks:{},getFileCache:()=>null};
  const app={vault,metadataCache:mc};
  const runtime=new Phase1Runtime(app,{getSettings:()=>({phase1Preset:"full",language:"en",protectedPaths:[]}),wake(){},resolveVaultPath:p=>p});
  await runtime.inspectPaths([target.path]);
  assert.deepEqual(reads,[target.path]);
  const findings=runtime.findings.get(target.path);
  assert.equal(findings.find(i=>i.check==="duplicates").count,512);
  assert(!findings.some(i=>i.check==="orphans"));
  runtime.destroy();
});

test("R07 redaction and protection rules match across punctuation and UTF-16 boundaries",async()=>{
  const G=await load("src/v24Guard.ts");
  const data="NOT"+"AREAL"+"CREDENTIAL";
  assert(G.containsCredential("🧪 SK-"+data));
  assert.equal(G.redactExportText("信息 token: "+data),"信息 token: [REDACTED]");
  assert.equal(G.redactExportText(" E:\\DEMO\\A.md")," [PATH]");
  assert(!G.isL3ProtectedPath("工程/报告.md"));
  assert(G.isL3ProtectedPath("测试项目/层/00000000-1111-2222-3333-123456789abc/报告.md"));
});
