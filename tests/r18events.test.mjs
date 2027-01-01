import test from "node:test";
import assert from "node:assert/strict";
import path from "node:path";
import { build } from "esbuild";

const bundle = await build({
  stdin: {
    contents: ["eventServer", "types", "pulseKernel", "sessionStore"]
      .map(n => 'export * from "./src/' + n + '";').join("\n") + '\nexport {TFile} from "obsidian";',
    resolveDir: process.cwd()
  },
  bundle: true, platform: "node", format: "esm", write: false,
  alias: { obsidian: path.resolve("tests/fixtures/obsidian-stub.js") }
});
const { plan, TFile, SessionStore, DEFAULT_SETTINGS, ConstellationEventServer } =
  await import("data:text/javascript;base64," + Buffer.from(bundle.outputFiles[0].text + "\n//# sourceURL=r18events.mjs").toString("base64"));

function fixture(t) {
  const notes = ["Draft.md", "Log.md"].map(p => new TFile(p));
  const settings = Object.freeze({ ...DEFAULT_SETTINGS, language:"en", agents:Object.freeze([]), nodeHeat7d:Object.freeze({}) });
  const app = {
    vault: {
      getMarkdownFiles: () => notes,
      getAbstractFileByPath: name => notes.find(f => f.path === name) ?? null,
      process: () => assert.fail("event attempted to edit a note")
    },
    metadataCache: { resolvedLinks:{}, getFileCache:() => ({}) }
  };
  const store = new SessionStore(app, {
    getSettings:() => settings, saveSettings:() => assert.fail("event attempted to persist settings"),
    isTestLoopRunning:() => false, isFrozen:() => false,
    onStateChanged(){}, onSessionEvent(){}, onHandoff(){}
  });
  t.after(() => store.destroy());
  const send = event => store.handleEvent(plan("ingest", [false, JSON.stringify(event)])[0]);
  return { store, send, ids: () => store.getActiveAgents().map(a => a.id) };
}

test("R18 no listener without credentials, no synthetic or local control fields on input", () => {
  const listener = new ConstellationEventServer({ getAuthToken: () => " ", onEvent: () => assert.fail() });
  listener.start(0);
  assert.equal(listener.isListening(), false);
  assert.equal(listener.server, undefined);
  assert.ok(listener.getLastError());
  const safe = { actor:"Writer", action:"read", note:"Draft.md" };
  const rows = data => plan("ingest", [true, data.map(r => JSON.stringify(r)).join("\n")]);
  for (const extra of [{is_test:true}, {is_local_edit:true}, {actor:"local-edit"}, {note:"../private.md"}, {actor:" "}, {state:7}]) {
    assert.equal(rows([safe,{...safe,...extra}]), null);
  }
  assert.equal(rows(Array(129).fill(safe)), null);
  const [clean] = rows([{...safe, command:"edit", avatar_url:"https://invalid.example/image", raw:"not for history"}]);
  assert.deepEqual(clean, { bot_id:"Writer", state:"reading", target_path:"Draft.md" });
});

test("R18 activity cards belong to the active task, a late finish stays in history", t => {
  const { store, send, ids } = fixture(t);
  assert.deepEqual(ids(), []);
  store.handleEvent({bot_id:"example",is_test:true,state:"reading"});
  store.handleEvent({bot_id:"editor",is_local_edit:true,state:"writing"});
  assert.deepEqual(ids(), []);
  send({actor:"Reviewer",action:"read",note:"Draft.md",task_id:"old",phase:"start"});
  send({actor:"Reviewer",action:"write",note:"Log.md",task_id:"new",phase:"start"});
  assert.deepEqual(ids(), ["Reviewer"]);
  assert.equal(send({actor:"Reviewer",action:"done",task_id:"old"}), false);
  assert.equal(store.getRealSessions().get("Reviewer").taskId, "new");
  assert.equal(store.getReplayBufferSnapshot("old").at(-1).state, "idle");
  assert.equal(send({actor:"Reviewer",action:"read",task_id:"old",note:"Draft.md"}), false);
  send({actor:"Reviewer",phase:"done",task_id:"new",summary:"Checked."});
  assert.deepEqual(ids(), []);
  assert.equal(store.getRealTrail()[0].event.summary, "Checked.");
  assert.equal(store.getRealTrail()[0].notePath, "Log.md");
  const history = store.getReplayBufferSnapshot("new");
  store.beginReplaySlots();
  try {
    store.handleEvent(history[0].event, true);
    assert.deepEqual(ids(), ["Reviewer"]);
    store.handleEvent(history[1].event, true);
    assert.deepEqual(ids(), []);
  } finally { store.endReplaySlots(); }
  assert.equal(store.getReplayBufferSnapshot("new").length, 2);
});

test("R18 unkeyed display actions retain their target, disappear on idle and replay the finish", t => {
  const { store, send, ids } = fixture(t);
  send({actor:"Line editor",action:"Checking references",note:"Draft.md"});
  const active = store.getRealSessions().get("Line editor");
  assert.equal(active.processLabel, "Checking references");
  assert.deepEqual(active.targetQueries, ["Draft.md"]);
  send({actor:"Line editor",action:"done"});
  assert.deepEqual(ids(), []);
  assert.deepEqual(store.getReplayBufferSnapshot().map(r=>r.state),["thinking","idle"]);
  send({actor:"Reader",action:"read",note:"Draft.md",ttl_ms:3000});
  store.getRealSessions().get("Reader").expiresAt = Date.now() - 1;
  store.sweepExpiredSessions();
  assert.deepEqual(ids(), []);
});
