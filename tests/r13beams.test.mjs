import test from "node:test";
import assert from "node:assert/strict";
import path from "node:path";
import { build } from "esbuild";

const bundle = await build({
  stdin: {
    contents: ["beamRenderer","dockPanel","sessionStore","v25Model","types","pulseKernel","scanReads"]
      .map(f => 'export * from "./src/' + f + '";').join("\n") + '\nexport { TFile } from "obsidian";',
    resolveDir: process.cwd(),
  },
  alias: { obsidian: path.resolve("tests/fixtures/obsidian-stub.js") },
  bundle: true, platform: "node", format: "esm", write: false,
});
const mod = await import("data:text/javascript;base64," + Buffer.from(bundle.outputFiles[0].text +
  "\n//# sourceURL=beam-regression.mjs").toString("base64"));
const { BeamRenderer, BeamBudget, DockPanel, SessionStore, TFile, DEFAULT_SETTINGS, kernel, floats } = mod;
const bot = { id: "qa", name: "QA", duty: "", color: "#868686", avatarUrl: "", accentRgb: "5,5,5" };
const paths = ["A.md","B.md","C.md","D.md","E.md","F.md","G.md","H.md","I.md"];
const note = paths.map(p => new TFile(p));
const oldWindow = globalThis.window;
globalThis.window = globalThis;
test.after(() => { globalThis.window = oldWindow; });
function host(t) {
  const app = { vault: { getMarkdownFiles: () => note, getAbstractFileByPath: p => note.find(n => n.path === p) },
    metadataCache: { resolvedLinks: {}, getFileCache: () => ({}) } };
  const settings = { ...DEFAULT_SETTINGS, agents: [bot], language: "zh", nodeHeat7d: {}, protectedPaths: [] };
  const store = new SessionStore(app, {
    getSettings: () => settings, onStateChanged(){}, onSessionEvent(){}, isFrozen:()=>false,
    isTestLoopRunning:()=>false, onHandoff(){}, saveSettings:async()=>{},
  });
  t.after(() => store.destroy());
  const send = fields => store.handleEvent({ bot_id: bot.id, task_id: "job", phase: "progress", ...fields });
  return { app, store, send, settings, session: () => store.getRealSessions().get(bot.id) };
}

function stage(sessions) {
  const painter = new BeamRenderer();
  const ctx = new Proxy({}, { get: (obj, key) => obj[key] ?? (() => ({ addColorStop() {} })) });
  const coords = new Map(paths.map((s,i) => [s,{ x: 60 + 15*i, y: 120 + i*23 }]));
  const budget = new BeamBudget();
  const port = { x: 640, y: 180 };
  let samples = 0;
  const frame = (time, extra = {}) => {
    samples = 0;
    budget.reset();
    painter.render(ctx, {
      perfNow: time, nowMs: time, isDarkTheme: true, settings: {}, width: 750, height: 470,
      sessions, coords, spotlightBotId: null, heatMap: new Map(), orphanIds: new Set(), missingLinks: [],
      resolveTargetNodeIds: s => s.targetQueries, getBotAnchorPoint: () => { samples++; return port; },
      getBotHandoffAnchorPoint: () => null, getOneHopNeighbors: () => [], beamBudget: budget, ...extra,
    });
    return painter.getRenderedLinks().map(l => [l.nodeId, l.isContext ? "context" : l.direction]).sort();
  };
  return { frame, painter, coords, port, budget, samples: () => samples };
}

test("R13 input/output are attributed per file, including native branches, with no input write pulse", t => {
  const { store, send, session } = host(t);
  send({phase: "start", state: "writing", input_path:"A", output_path:"B"});
  assert.deepEqual(session().readTargets, ["A.md"]);
  assert.deepEqual(session().writeTargets, ["B.md"]);
  const { painter, frame } = stage(store.getRealSessions());
  const linked = { getOneHopNeighbors: id => id === "A.md" ? ["B.md"] : [] };
  frame(0, linked);
  assert.deepEqual(frame(400, linked), [["A.md","read"],["B.md","write"]]);
  assert.equal(painter.beamStates.size, 1);
  const branch = painter.getRenderedLinks().find(row => row.nodeId === "B.md");
  assert.deepEqual([branch.arcX, branch.arcY], [67.5, 131.5]);
  assert.deepEqual([...painter.getActiveLinkedNodeIds(null)], ["A.md","B.md"]);
  assert.deepEqual(painter.writeZapPulses.map(p=>p.originId), ["B.md"]);
  assert.deepEqual(store.getNodeTouchHistory("A.md").map(x=>x.action), ["read"]);
  assert.deepEqual(store.getNodeTouchHistory("B.md").map(x=>x.action), ["write"]);
});

test("R13 pathless progress retains visual context only, then retires it on real replacement or finish", t => {
  const { store, send, settings, session } = host(t);
  send({ phase: "start", state: "writing", input_path:"A", output_path:"B" });
  const { frame, painter, budget } = stage(store.getRealSessions());
  frame(0); frame(450);
  const prior = structuredClone(settings.nodeHeat7d);
  for (const state of ["thinking", "reviewing", "writing", "waiting", "unknown", undefined]) {
    send({ state, status_text: "progress" });
    assert.deepEqual(session().readTargets, []);
    assert.deepEqual(session().writeTargets, []);
    assert.deepEqual(session().targetQueries, []);
    assert.deepEqual(frame(1600), [["A.md","context"],["B.md","context"]]);
    assert.equal(painter.writeZapPulses.length, 0);
    assert.equal(budget.count(), 0);
  }
  assert.deepEqual(settings.nodeHeat7d, prior);
  assert.equal(store.getNodeTouchHistory("B.md").length, 1);
  send({ state: "reading", input_path:"C.md" });
  frame(1700);
  assert.deepEqual(frame(1750), [["C.md","read"]]);
  send({phase:"done", state:"idle"});
  assert.deepEqual(frame(1800), []);
  assert.equal(painter.getActiveLinkedNodeIds(null).size, 0);
  frame(2400);
  assert.equal(painter.beamStates.size, 0);
});

test("R13 context never crosses task, expiration, explicit empty scope, unknown activity or legacy packets", t => {
  for (const fields of [
    { phase: "start", task_id: "other" }, { task_id: undefined }, { target_paths: [] }, { context_paths: [] },
    { state: "unrecognized", context_paths: ["B.md"] }, { phase: "error" }, { expired: true },
  ]) {
    const { send, session } = host(t);
    send({ phase:"start", state:"reading", input_path:"A" });
    if (fields.expired) session().expiresAt = Date.now() - 100;
    send({ state:"thinking", ...fields });
    assert.deepEqual(session().contextPaths, []);
  }
});

test("R13 merging uses stable real roots even after permutations and covers more than six neighbours", t => {
  const { send, store } = host(t);
  send({ phase:"start", state:"reading", target_paths: paths });
  const { frame, painter } = stage(store.getRealSessions());
  const topology = { getOneHopNeighbors: id => id === paths[0] ? paths.slice(1) : [paths[0]] };
  frame(0, topology);
  const first = frame(400, topology);
  assert.equal(first.length, paths.length);
  send({ state:"reading", target_paths: paths.slice().reverse() });
  assert.deepEqual(frame(500, topology), first);
  assert.deepEqual([...painter.beamStates.keys()], ["qa::A.md"]);
});

test("R13 many active targets share one anchor sample and leave motion for the eye without disappearing", t => {
  const { send, store } = host(t);
  send({ phase:"start", state:"reading", target_paths: paths });
  const { frame, painter, budget, samples, port, coords } = stage(store.getRealSessions());
  const eye = { codexScreenPt: { x: 200, y: 160 }, codexVesselNodeIds: paths.slice(1,4) };
  frame(0, eye);
  const first = frame(400, eye);
  assert.equal(first.length, paths.length);
  assert.equal(budget.count(), 1);
  port.y += 40;
  coords.get(paths[0]).y += 128;
  send({ state:"reviewing", target_paths: paths.slice().reverse() });
  assert.deepEqual(frame(416, eye), first);
  assert.equal(samples(), 1);
  const curves = [...painter.beamStates.values()].map(b => b.curve);
  assert.ok(curves[0][1] > 180 && curves[0][1] < 220);
  assert.ok(curves.every(c => c[1] === curves[0][1] && c.every(Number.isFinite)));
  coords.get(paths[0]).x = -22;
  assert.deepEqual(frame(432, eye), first.slice(1));
  painter.clearAll();
  assert.deepEqual(painter.getRenderedLinks(), []);
});

test("R13 Rust routing damps lane insertions, preserves moving endpoints and never flips near vertical", () => {
  const row = 106;
  const route = (count, shift, old) => {
    const arr = floats(row * count);
    arr.fill(0);
    for (let i = 0; i < count; i++) {
      const start = i * row;
      arr.set([240, 20+i*25, 0,0,0,0, 240+shift, 440-i*12, 1, 0, i], start);
      arr.set([old?.bend ?? NaN, 16], start + 104);
      if (old && !i) { arr[12] = 1; arr.set(old.curve, 14); }
    }
    kernel().beam_paths(count, 200,0,0,0,0);
    return {curve: arr.slice(0,8), bend: arr[104], points: arr.slice(14,80)};
  };
  let a = route(1,-.25);
  for (let i = 0; i < 100; i++) {
    const shift = i%2 ? -.25 : .25;
    const b = route(i%2 ? 2 : 8, shift, a);
    assert.deepEqual([...b.points.slice(-2)], [240+shift,440]);
    assert.ok(b.points.every((p,j) => Math.abs(p-a.points[j]) < 5));
    a=b;
  }
});

test("R13 heartbeats never swap active cards, genuine urgency still moves a card above them", () => {
  const panel = Object.create(DockPanel.prototype);
  const agents = ["idle", "a", "b"].map(id=>({id}));
  const sessions = new Map([["a",{updatedAt:10}],["b",{updatedAt:11}]]);
  const orders = [];
  Object.assign(panel, {
    prevActiveBotIds:new Set(), cardEls:new Map(), badgeEls:new Map(), elapsedEls:new Map(),
    cb:{getFocusedBotId:()=>null}, lastCardOrderKey:"", lastRankAt:0,
    applyPhase2Layout(){}, applyFlipOrder(ids){orders.push(ids)},
  });
  panel.updateCardsState(agents,sessions,{});
  for (let i=0; i<20; i++) {
    sessions.get(i%2?"a":"b").updatedAt+=100;
    panel.lastRankAt = 0;
    panel.updateCardsState(agents,sessions,{});
  }
  sessions.get("b").state="waiting";
  panel.updateCardsState(agents,sessions,{});
  assert.deepEqual(orders,[["a","b","idle"],["b","a","idle"]]);
});

test("R13 missing and ambiguous fallback queries share one revision, never a stale TFile", t => {
  const { app, store } = host(t);
  const files = new Map(["One/Card.md","Two/Card.md","Tree/North.md"].map(p => [p, new TFile(p)]));
  let scans = 0;
  app.vault.getAbstractFileByPath = p => files.get(p);
  app.vault.getMarkdownFiles = () => { scans++; return [...files.values()]; };
  assert.equal(store.resolveVaultPath("Tree/North.md"), "Tree/North.md");
  assert.equal(scans,0);
  for (let i=0;i<50;i++) {
    assert.equal(store.resolveVaultPath("Missing"), "Missing");
    assert.equal(store.resolveVaultPath("card"), "card");
    assert.equal(store.resolveVaultPath("tree/noRth"), "Tree/North.md");
    assert.equal(store.resolveVaultPath("north"), "Tree/North.md");
  }
  assert.equal(scans,1);
  files.set("Tree/North.md", new TFile("Tree/North.md"));
  assert.equal(store.resolveVaultPath("north"), "north");
  files.delete("One/Card.md");
  mod.invalidateObservation(app);
  assert.equal(store.resolveVaultPath("card"), "Two/Card.md");
  assert.equal(scans,2);
  files.set("New/Card.md", new TFile("New/Card.md"));
  mod.invalidateObservation(app, files.get("New/Card.md"));
  assert.equal(store.resolveVaultPath("card"), "card");
  assert.equal(scans,3);
});

test("R13 demo touches cannot alter real activity, retained context follows rename and stops on deletion", t => {
  const { send, session, store, settings } = host(t);
  send({ phase:"start", state:"reading", input_path:"A.md" });
  send({ phase:"start", state:"writing", output_path:"A.md", is_test:true });
  send({ phase:"start", state:"writing", output_path:"C.md", bot_id:"other", is_test:true });
  assert.deepEqual(store.getNodeTouchHistory("A.md").map(r=>r.action),["read"]);
  assert.equal(store.getNodeTouchHistory("C.md").length, 0);
  assert.equal(settings.nodeHeat7d["C.md"], undefined);
  store.cb.isTestLoopRunning = () => true;
  assert.deepEqual(store.getNodeTouchHistory("A.md").map(r=>r.action),["write"]);
  store.clearTestBucket();
  assert.deepEqual(store.getNodeTouchHistory("A.md"), []);
  store.cb.isTestLoopRunning = () => false;
  send({state:"reviewing"});
  store.handleNoteRenamed("A.md","B.md");
  assert.deepEqual(session().contextPaths, ["B.md"]);
  store.handleNoteDeleted("B.md");
  assert.deepEqual(session().contextPaths, []);
  assert.equal(store.getNodeTouchHistory("B.md").length, 0);
});

test("R13 hidden native edges and demo mode cannot be reintroduced by a metadata neighbour", t => {
  const { send, store } = host(t);
  send({phase:"start",state:"reading",target_paths:["A.md","B.md"]});
  const { frame, painter } = stage(store.getRealSessions());
  const hidden = { hasNativeLink: () => false, getOneHopNeighbors: () => ["A.md","B.md"] };
  frame(0, hidden);
  assert.equal(frame(400, hidden).length,2);
  assert.equal(painter.beamStates.size, 2);
  painter.clearAll();
  frame(500, { ...hidden, demo:true, hasNativeLink:()=>assert.fail("demo cannot manufacture edges") });
  assert.equal(painter.beamStates.size, 2);
});

test("R13 unkeyed legacy progress replays in the same timeline without adopting the last task's notes", t => {
  const { send, store } = host(t);
  send({ phase:"start", state:"reading", input_path:"A.md" });
  send({ task_id:undefined, state:"reviewing" });
  const frames = store.getReplayBufferSnapshot("job");
  assert.equal(frames.length, 2);
  store.beginReplaySlots();
  for (const packet of frames) store.handleEvent(packet.event, true);
  assert.equal(store.getActiveSessions().get(bot.id).taskId, "job");
  assert.deepEqual(store.getActiveSessions().get(bot.id).contextPaths, []);
});
