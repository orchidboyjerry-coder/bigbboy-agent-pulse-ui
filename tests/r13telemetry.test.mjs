import test from "node:test";
import assert from "node:assert/strict";
import path from "node:path";
import { build } from "esbuild";

const code = await build({
  stdin: { contents: 'export {NodeTelemetryStore} from "./src/nodeTelemetry";export * from "./src/scanReads";export {TFile} from "obsidian";', resolveDir: process.cwd() },
  bundle: true, write: false, platform: "node", format: "esm",
  alias: { obsidian: path.resolve("tests/fixtures/obsidian-stub.js") }
});
const { NodeTelemetryStore, observeNote, invalidateObservation, TFile } =
  await import("data:text/javascript;base64," + Buffer.from(code.outputFiles[0].contents).toString("base64"));

function fixture(t) {
  const previous = globalThis.window;
  let seq = 0, lists = 0, reads = 0, refreshes = 0;
  const jobs = new Map(), events = new Map(), pulses = [];
  globalThis.window = {
    setTimeout(fn, ms) { jobs.set(++seq, { fn, ms }); return seq; },
    clearTimeout(id) { jobs.delete(id); }
  };
  const handlers = { on(name, fn) { events.set(name, fn); return name; }, offref() {} };
  const a = new TFile("A.md"), b = new TFile("drafts/B.md");
  a.stat.mtime = b.stat.mtime = Date.now() - 7 * 86400000;
  const files = new Map([[a.path, a], [b.path, b]]);
  const bodies = new Map([[a, "- [ ] expired due: 2000-02-01"], [b, "draft"]]);
  const vault = {
    ...handlers,
    getAbstractFileByPath: p => files.get(p),
    getMarkdownFiles() { lists++; return [...files.values()]; },
    async cachedRead(f) { reads++; return bodies.get(f); }
  };
  const metadataCache = { ...handlers, getFileCache: () => ({}), resolvedLinks: {}, unresolvedLinks: {} };
  const app = { vault, metadataCache, workspace: { ...handlers, getActiveFile: () => null } };
  const settings = { language: "en", staleDays: 3, exemptFolders: ["drafts"], oscillationThreshold: 2 };
  const store = new NodeTelemetryStore(app, () => settings, () => refreshes++, p => pulses.push(p));
  store.init();
  t.after(() => { store.destroy(); globalThis.window = previous; });
  async function run(ms) {
    for (const [id, task] of [...jobs]) {
      if (task.ms === ms && jobs.delete(id)) task.fn();
    }
    await new Promise(resolve => setImmediate(resolve));
  }
  const emit = (key, ...args) => events.get(key)(...args);
  return { app, a, b, store, emit, run, jobs, pulses, bodies, files, settings,
    get reads() { return reads; }, get lists() { return lists; }, get refreshes() { return refreshes; } };
}

test("R13 startup metadata bursts cannot cancel the initial scan or repeat the shared vault read", async t => {
  const f = fixture(t);
  const prior = observeNote(f.app, f.a);
  for (let n = 0; n < 60; n++) { f.emit("changed", f.a); f.emit("resolved"); }
  assert.equal(f.jobs.size, 1);
  await f.run(300);
  assert.equal(await prior, f.bodies.get(f.a));
  assert.equal(f.lists, 1);
  assert.equal(f.reads, 2);
  assert.equal(f.store.getSnapshot(f.a.path).tasksOverdue, 1);
  assert.equal(f.store.getSnapshot(f.a.path).isStale, true);
  assert.equal(f.store.getSnapshot(f.b.path).isStale, false);
  assert.equal(f.pulses.length, 1);
  assert.equal(f.refreshes, 1);
});

test("R13 metadata refreshes preserve stale settings, ignore self/zero edges and never simulate edits", async t => {
  const f = fixture(t), cache = f.app.metadataCache;
  cache.resolvedLinks[f.a.path] = { [f.a.path]: 1, [f.b.path]: 0 };
  await f.run(300);
  const a = f.store.getSnapshot(f.a.path), b = f.store.getSnapshot(f.b.path);
  assert.equal(a.isOrphan, true);
  assert.equal(b.isOrphan, true);
  f.pulses.length = 0;
  cache.resolvedLinks[f.a.path][f.b.path] = 1;
  cache.unresolvedLinks[f.a.path] = { missing: 1, cleared: 0 };
  f.bodies.set(f.a, "new");
  invalidateObservation(f.app, f.a);
  f.emit("modify", f.a);
  await observeNote(f.app, f.a);
  for (let i = 0; i < 4; i++) {
    f.emit("changed", f.a);
    await f.run(300);
    f.emit("resolved");
    await f.run(350);
  }
  assert.ok(a.lastNewLinkAt > 0);
  assert.equal(a.brokenLinks, 1);
  assert.equal(a.outLinks, 1);
  assert.equal(b.inLinks, 1);
  const context = f.store.getGraphContext(f.a.path);
  assert.deepEqual(context.incoming, []);
  assert.deepEqual(context.outgoing, [f.b.path]);
  assert.deepEqual(context.brokenTargets, ["missing"]);
  assert.equal(b.isOrphan, false);
  assert.equal(a.isStale, true);
  assert.equal(b.isStale, false);
  assert.equal(f.store.editHistory.get(f.a.path).length, 1);
  assert.equal(f.reads, 3);
  assert.equal(f.pulses.length, 1);
});

test("R13 delayed replaced or deleted notes cannot resurrect a snapshot or publish stale alerts", async t => {
  const f = fixture(t);
  await f.run(300);
  const old = f.store.getSnapshot(f.a.path);
  const before = old.words;
  let release;
  f.app.vault.cachedRead = () => new Promise(r => { release = r; });
  invalidateObservation(f.app, f.a);
  f.emit("modify", f.a);
  await f.run(300);
  f.files.set(f.a.path, new TFile(f.a.path));
  release("overwritten");
  await new Promise(r => setImmediate(r));
  assert.equal(old.words, before);
  f.emit("modify", f.a);
  f.files.delete(f.a.path);
  f.emit("delete", f.a);
  await f.run(300);
  await f.run(400);
  assert.equal(f.store.getSnapshot(f.a.path), null);
});

test("R13 unloading during the first batch cancels pending write checks and prevents late callbacks", async t => {
  const f = fixture(t);
  let release;
  f.app.vault.cachedRead = async file => file === f.a ? new Promise(r => { release = r; }) : "";
  await f.run(300);
  f.store.recordBotEvent(f.a.path, "qa", "QA", "#fff", "write");
  assert.equal(f.store.pendingBotWrites.size, 1);
  const count = f.refreshes;
  f.store.destroy();
  assert.equal(f.store.pendingBotWrites.size, 0);
  release("- [ ] stale due: 2000-01-01");
  await new Promise(r => setImmediate(r));
  assert.equal(f.store.getSnapshot(f.a.path).tasksOverdue, 0);
  assert.equal(f.pulses.length, 0);
  assert.equal(f.refreshes, count);
});
