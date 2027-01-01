import test from "node:test";
import assert from "node:assert/strict";
import { fileURLToPath } from "node:url";
import path from "node:path";
import fs from "node:fs";
import esbuild from "esbuild";
import { r06Cases } from "./r06.cases.mjs";
const root = fileURLToPath(new URL("..", import.meta.url));
const built = await esbuild.build({
  stdin: {
    contents: [
      'export * from "./src/scanReads"',
      'export * from "./src/phase1Runtime"',
      'export * from "./src/phase4InsightsRuntime"',
      'export * from "./src/codexRuntime"',
      'export * from "./src/codexI18n"',
      'export * from "./src/codexWatcher"',
      'export * from "./src/localNotes"',
      'export * from "./src/noteGraph"',
      'export * from "./src/sessionStore"',
      'export * from "./src/types"',
      'export * from "./src/interactiveBridge"',
      'export { CodexJellyfishRenderer } from "./src/codexJellyfish"',
      'export { NativeGraphOverlayManager } from "./src/nativeGraphOverlay"',
      'export { TFile, Menu, Modal, ButtonComponent, FuzzySuggestModal } from "obsidian"',
      'export { applyAutoFixes, applyYellowCandidate, undoLastRepair, loadUndoHistoryFromPluginDir, scanVaultForRepair } from "./src/vaultRepairEngine"',
    ].join("\n"),
    resolveDir: root,
    loader: "ts",
  },
  bundle: true,
  loader: { ".png": "dataurl" },
  external: ["electron"],
  platform: "node",
  write: false,
  format: "esm",
  plugins: [
    {
      name: "vault",
      setup(b) {
        b.onResolve({ filter: /^obsidian$/ }, () => ({
          path: path.join(root, "tests/fixtures/obsidian-stub.js"),
        }));
      },
    },
  ],
});
const mod = await import(
  "data:text/javascript;base64," + Buffer.from(built.outputFiles[0].text + "\n//# sourceURL=codex-tests.bundle.mjs").toString("base64")
);
const drain = () => new Promise((resolve) => setImmediate(resolve));
for (const is_test of [false, true])
  test("Session store: A → B → delayed A + final digest, " + (is_test ? "test" : "normal"), () => {
    let writes = 0;
    const settings = {
      ...mod.DEFAULT_SETTINGS,
      agents: [{ id: "Q", name: "Q", duty: "", color: "#112233", accentRgb: "0,0,0", avatarUrl: "" }],
    };
    const store = new mod.SessionStore(
      { vault: { getMarkdownFiles: () => [] } },
      {
        getSettings: () => settings,
        saveSettings: async () => {
          writes++;
        },
        isTestLoopRunning: () => is_test,
        onStateChanged() {},
        onSessionEvent() {},
        onHandoff() {},
      }
    );
    const send = (task_id, phase, state) =>
      store.handleEvent({ bot_id: "Q", is_test, task_id, phase, state, summary: task_id + " " + phase });
    send("a", "start", "thinking");
    send("b", "start", "thinking");
    send("a", "progress", "reading");
    assert.equal(store.getActiveSessions().get("Q").taskId, "b");
    send("a", "done", "idle");
    send("a", "done", "idle");
    send("a", "progress", "reading");
    assert.equal(store.getActiveSessions().get("Q").taskId, "b");
    assert.deepEqual(
      store.getReplayBufferSnapshot("a").map((i) => i.event.phase),
      ["start", "done"]
    );
    send("b", "progress", "reading");
    send("b", "progress", "reviewing");
    send("b", "done", "idle");
    assert.equal(store.getActiveSessions().size, 0);
    assert.equal(store.getReplayBufferSnapshot("b").length, 4);
    assert.equal(store.getReplayBufferSnapshot("b").at(-1).event.summary, "b done");
    store.handleEvent({ bot_id: "Codex", is_test, state: "thinking" });
    store.handleEvent({ bot_id: "Stranger", is_test: true, state: "thinking" });
    store.handleEvent({ bot_id: "Q", bot_name: "Do not persist", is_test: true, state: "thinking" });
    assert.equal(settings.agents.length, 1);
    assert.equal(settings.agents[0].name, "Q");
    assert.equal(writes, 0);
  });

test("Narrow watcher filtering leaves unrelated Codex threads enabled", () => {
  const hits = [],
    id = "00000000-0000-4000-8000-000000000001";
  const w = new mod.CodexSessionWatcher(
    { vault: { getMarkdownFiles: () => [], adapter: { getBasePath: () => "/vault" } } },
    (sig) => hits.push(sig),
    () => [],
    () => "en",
    (v) => v === id
  );
  const line = JSON.stringify({ payload: { type: "task_complete" } });
  w.processLines({ sessionId: "rollout-date-" + id, cwd: "", eventCount: 0 }, [line]);
  w.processLines({ sessionId: "unmatched", cwd: "", eventCount: 0 }, [
    JSON.stringify({ type: "session_meta", payload: { id } }),
    line,
  ]);
  assert.equal(hits.length, 0);
  w.processLines({ sessionId: "another", cwd: "", eventCount: 0 }, [line]);
  assert.equal(hits.length, 1);
  assert.equal(hits[0].state, "complete");
});
function botFixture(t, testing = false) {
  const settings = { ...mod.DEFAULT_SETTINGS, language: "en",
    agents: [{ id: "Q", name: "Q", duty: "", color: "#112233", accentRgb: "0,0,0", avatarUrl: "" }] };
  const effects = [];
  const effect = (kind) => () => { effects.push(kind); };
  const store = new mod.SessionStore(
    { vault: { getMarkdownFiles: () => [], getAbstractFileByPath: () => null } },
    {
      getSettings: () => settings, saveSettings: effect("save"), isTestLoopRunning: () => testing,
      isFrozen: () => false, onStateChanged: effect("changed"),
      onSessionEvent: effect("session"), onHandoff: effect("arc"),
    }
  );
  const overlay = Object.assign(Object.create(mod.NativeGraphOverlayManager.prototype), {
    store, cb:store.cb,overlays:new Map(), mutedBotIds: new Set(),  recordPhase2: effect("phase"),
    getActiveAgents: () => store.getActiveAgents(), phase1: { noteWrite: effect("write") },
    telemetry: { recordBotEvent: effect("telemetry") }, physicalFeedback: { trigger: effect("feedback") },
    relayTracker: { recordBotTouch: effect("relay") },
  });
  const oldWindow = globalThis.window;
  globalThis.window = globalThis;
  t.after(() => { store.destroy(); globalThis.window = oldWindow; });
  const event = (task_id, phase, state, extra = {}) =>
    overlay.handleEvent({ bot_id: "Q", is_test: testing, task_id, phase, state, ...extra });
  const active = () => store.getActiveSessions().get("Q")?.taskId;
  return { event, active, store, effects, settings };
}

test("R05 D1: discarded events cause no SSE, telemetry, write, conflict or visual side effects", (t) => {
  const { event, active, effects, settings, store } = botFixture(t);
  event("a", "start", "thinking");
  event("b", "start", "thinking");
  event("a", "done", "idle");
  effects.length = 0;
  event("a", "progress", "writing", { target_path: "A.md", bot_name: "stale" });
  event("a", "done", "idle");
  event("b", "start", "thinking");
  assert.deepEqual(effects, []);
  assert.equal(settings.agents[0].name, "Q");
  assert.equal(active(), "b");
  assert.deepEqual(store.getReplayBufferSnapshot("a").map((i) => i.event.phase), ["start", "done"]);
  event("b", "progress", "writing", { target_path: "B.md" });
  for (const name of ["phase", "session", "write", "telemetry", "feedback", "relay"]) assert.ok(effects.includes(name));
  event("b", "done", "idle");
  event(undefined, "progress", "thinking");
  assert.equal(store.getActiveSessions().size, 1);
  event(undefined, "done", "idle");
  assert.equal(store.getActiveSessions().size, 0);
});

for (const testing of [false, true])
  test("R05 D2: ordered multi-task and single-task replay, isolated test=" + testing, (t) => {
    t.mock.timers.enable({apis: ["Date", "setTimeout"], now: 100000});
    const { event, store, active, effects } = botFixture(t, testing);
    event("a", "start", "thinking");
    event("b", "start", "thinking");
    event("a", "done", "idle");
    event("b", "done", "idle");
    event("b", "done", "idle");
    effects.length = 0;
    store.replayRecentActivity();
    const sequence = [0,800,800,800].map((ms) => { t.mock.timers.tick(ms); return active(); });
    assert.deepEqual(sequence, ["a", "b", "b", undefined]);
    t.mock.timers.tick(1000);
    store.replayRecentActivity("b");
    t.mock.timers.tick(0);
    assert.equal(active(), "b");
    t.mock.timers.tick(2400);
    assert.equal(active(), undefined);
    assert.ok(effects.every((x) => ["changed", "session"].includes(x)));
    assert.equal(store.getReplayBufferSnapshot().length, 4);
    assert.equal((testing ? store.getRealSessions() : store.getTestSessions()).size, 0);
  });

test("R05 D2: playback cannot replace a newer live job or write to bot settings", (t) => {
  t.mock.timers.enable({apis: ["Date", "setTimeout"], now: 57000});
  const { event, store, active, effects } = botFixture(t);
  event("old", "start", "reading");
  event("old", "done", "idle");
  event("new", "start", "thinking");
  effects.length = 0;
  store.replayRecentActivity("old");
  t.mock.timers.tick(0);
  assert.equal(active(),"old");
  assert.equal(store.getRealSessions().get("Q").taskId, "new");
  event("new", "progress", "reviewing");
  t.mock.timers.tick(2400);
  assert.equal(active(), undefined);
  t.mock.timers.tick(900);
  assert.equal(active(),"new");
  assert.equal(store.getRealSessions().get("Q").state,"reviewing");
  assert.ok(!effects.includes("save"));
});

test("R11 continuous demo and repeated demo replays cannot evict or expose real task history", t => {
  t.mock.timers.enable({apis:["Date","setTimeout"], now:100000});
  const {event,store,effects}=botFixture(t,true);
  let demo=true;
  store.cb.isTestLoopRunning=()=>demo;
  event("live","start","thinking",{is_test:false});
  for(let i=0;i<144;i++)event("sim-"+i,"start","reading");
  event("live","done","idle",{is_test:false});
  assert.equal(effects.includes("SSE"),false);
  const rows=store.getReplayBufferSnapshot();
  assert.ok(rows.length>0&&rows.every(r=>r.isTest));
  assert.equal(store.getReplayBufferSnapshot("live").length,0);
  for(let i=0;i<2;i++){
    store.replayRecentActivity();
    assert.equal(store.isReplaying(),true);
    t.mock.timers.tick(15000);
    assert.equal(store.isReplaying(),false);
    assert.equal(store.cb.isTestLoopRunning(),true);
  }
  demo=false;
  store.clearTestBucket();
  assert.deepEqual(store.getReplayBufferSnapshot().map(r=>[r.taskId,r.event.phase]),[["live","start"],["live","done"]]);
  assert.ok(store.getActivityTrail().every(r=>!r.isTest));
});

r06Cases({mod,botFixture});
