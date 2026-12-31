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
      'export * from "./src/codexTasks"',
      'export * from "./src/codexRuntime"',
      'export * from "./src/codexI18n"',
      'export * from "./src/codexWatcher"',
      'export * from "./src/codexEvidence"',
      'export * from "./src/localNotes"',
      'export * from "./src/noteGraph"',
      'export * from "./src/notePanels"',
      'export * from "./src/sessionStore"',
      'export * from "./src/types"',
      'export * from "./src/interactiveBridge"',
      'export { CodexUI } from "./src/codexView"',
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
const { CodexTasks, CodexError, actionId, account, matchTurn, finalAnswer, readTurn, dispatchNodesToBot } = mod;
const drain = () => new Promise((resolve) => setImmediate(resolve));
const answer = (text, phase = "final_answer", id = "answer") => ({ id, type: "agentMessage", text, phase });
const msg = (id, content = "request") => ({
  type: "userMessage",
  id: "q",
  content: [{ type: "text", text: "[BBP:" + id + "]\n" + content }],
});
function vault(t, initial = [], cwd = "/vault") {
  let frame,
    lost,
    rows = structuredClone(initial),
    user = "first",
    workspace = "ws",
    n = 0,
    k = 0,
    allow = true;
  const calls = [],
    responses = [],
    changes = [],
    approvals = [],
    threads = new Map();
  const request = async (method, p = {}) => {
    calls.push({ method, p });
    if (method === "account/read") return { account: user ? { type: "chatgpt", planType: "pro" } : null, userId: user };
    if (method === "account/rateLimits/read")
      return { ordinaryUsageAllowed: allow, accountId: workspace, rateLimits: {} };
    if (method === "thread/start" || method === "thread/resume") {
      const id = p.threadId || "thread-" + ++n;
      if (!threads.has(id)) threads.set(id, []);
      return {
        thread: { id, status: { type: "idle" } },
        approvalPolicy: "on-request",
        sandbox: { type: "readOnly", networkAccess: false },
        modelProvider: "openai",
      };
    }
    if (method === "turn/start") {
      const id = "turn-" + ++k;
      threads
        .get(p.threadId)
        .push({ id, status: "inProgress", items: [{ id: "u", type: "userMessage", content: p.input }] });
      return { turn: { id, status: "inProgress" } };
    }
    if (method === "thread/turns/list") return { data: threads.get(p.threadId) || [] };
    if (method === "thread/read") return {
      thread: { id: p.threadId, status: { type: "idle" }, turns: threads.get(p.threadId) || [] },
    };
    if (method === "turn/interrupt") return {};
    throw Error("unexpected " + method);
  };
  const wire = {
    request,
    close() {},
    reply(id, params) {
      responses.push({ id, params });
    },
  };
  const host = {
    readLocal: () => rows,
    writeLocal: (r) => {
      rows = structuredClone(r);
    },
    cwd,
    preferred: () => undefined,
    openExternal: () => {},
    language: () => "zh",
    readNote: async (p) => "content of " + p + " 2244",
    changed: (obj) => {
      if (obj)
        changes.push({ state: obj.state, saved: rows.find((r) => r.id === obj.id)?.state, answer: obj.answer });
    },
    approve: (_, a) => approvals.push(a),
  };
  const tasks = new CodexTasks(host, async (receive, close) => {
    frame = receive;
    lost = close;
    return { wire, runtime: { path: "fixture", version: "fixture", source: "cli" } };
  });
  t.after(() => tasks.shutdown());
  const send = (task, method, extra = {}, id) =>
    frame({ method, params: { threadId: task.threadId, turnId: task.turnId, ...extra }, id });
  const start = (task) => send(task, "turn/started", { turn: { id: task.turnId, status: "inProgress" } });
  const final = (task, status = "completed", item = answer("complete")) => {
    if (item) send(task, "item/completed", { item });
    send(task, "turn/completed", { turn: { id: task.turnId, status } });
  };
  const draft = (parent, id = actionId()) => ({
    id,
    origin: parent ? "continue" : "graph",
    request: "summary",
    paths: ["A.md", "B.md", "A.md"],
    owner: tasks.current.key,
    parent,
  });
  return {
    tasks,
    draft,
    wire,
    host,
    send,
    start,
    final,
    calls,
    responses,
    changes,
    approvals,
    threads,
    rows: () => rows,
    user: (x) => {
      user = x;
    },
    workspace: (x) => {
      workspace = x;
    },
    lost: () => lost(),
    limit: (x) => {
      allow = x;
    },
    count: (key) => calls.filter((x) => x.method === key).length,
  };
}

test("Codex: one action, two Markdown notes, no duplicate turn or tool-driven callbacks", async (t) => {
  const v = vault(t);
  await v.tasks.check();
  const d = v.draft(),
    a = v.tasks.start(d);
  assert.equal(v.tasks.start(d), a);
  await drain();
  assert.equal(a.state, "submitted");
  assert.equal(v.count("turn/start"), 1);
  const sent = v.calls.find((c) => c.method === "turn/start").p;
  assert.match(sent.input[0].text, /content of A\.md/);
  assert.match(sent.input[0].text, /content of B\.md/);
  assert.equal(sent.input[0].text.split("content of A.md").length, 2);
  const params = v.calls.find((c) => c.method === "thread/start").p;
  assert.equal(params.sandbox, "read-only");
  assert.equal(params.approvalPolicy, "on-request");
  assert.equal(params.modelProvider, "openai");
  assert.equal(params.model, undefined);
  assert.equal(v.tasks.ownsThread(a.threadId), true);
  v.start(a);
  v.send(a, "item/started", { item: { type: "userMessage", id: "u" } });
  assert.equal(a.state, "running");
  v.send(a, "item/completed", { item: answer("only commentary", "commentary", "c") });
  v.send(a, "item/completed", { item: answer("partial", "partial_answer", "p") });
  v.send(a, "item/started", { item: { id: "call", type: "commandExecution" } });
  assert.equal(a.state, "tool");
  v.send(a, "item/completed", {
    item: { id: "call", type: "commandExecution", aggregatedOutput: "secret-do-not-store" },
  });
  v.send(a, "item/agentMessage/delta", { itemId: "final", delta: "last fragment" });
  assert.equal(a.state, "generating");
  assert.equal(a.answer, undefined);
  v.send(a, "item/completed", { item: answer("full result", "final_answer", "final") });
  assert.equal(a.answer, undefined);
  v.final(a, "completed", null);
  v.final(a, "completed", null);
  assert.equal(a.answer, "full result");
  assert.equal(a.state, "completed");
  assert.equal(v.changes.filter((c) => c.state === "completed").length, 1);
  assert.equal(v.changes.at(-1).saved, "completed");
  assert.equal(v.count("turn/start"), 1);
  assert.equal(v.responses.length, 0);
  assert.doesNotMatch(JSON.stringify(v.rows()), /secret-do-not-store|only commentary|content of A|last fragment/);
  assert.equal(v.tasks.start(d), a);
  assert.equal(v.count("turn/start"), 1);
});

test("Codex: two independent jobs can finish out of order and foreign notifications are ignored", async (t) => {
  const v = vault(t);
  await v.tasks.check();
  const a = v.tasks.start(v.draft()),
    b = v.tasks.start(v.draft());
  await drain();
  v.start(a);
  v.start(b);
  v.send(b, "turn/completed", { turn: { id: a.turnId, status: "completed" } });
  v.send(a, "item/completed", { turnId: b.turnId, item: answer("wrong") });
  v.final(a, "completed", answer("A"));
  assert.equal(b.state, "accepted");
  assert.equal(b.answer, undefined);
  v.final(b, "completed", answer("B"));
  assert.equal(b.answer, "B");
  assert.equal(a.answer, "A");
  assert.notEqual(a.threadId, b.threadId);
  assert.equal(v.count("turn/start"), 2);
});

test("Codex: follow-up resumes a persisted thread without re-reading or resending source notes", async (t) => {
  const v = vault(t);
  await v.tasks.check();
  const first = v.tasks.start(v.draft());
  await drain();
  v.start(first);
  v.final(first);
  const re = vault(t, v.rows());
  await re.tasks.check();
  const old = re.tasks.list()[0];
  assert.equal(old.answer, "complete");
  assert.equal(re.count("turn/start"), 0);
  re.host.readNote = async () => {
    throw Error("follow-up must use history");
  };
  const next = re.tasks.start(re.draft(old));
  await drain();
  assert.equal(re.count("thread/resume"), 1);
  assert.equal(re.count("thread/start"), 0);
  assert.equal(next.threadId, old.threadId);
  assert.notEqual(next.id, old.id);
  assert.equal(re.count("turn/start"), 1);
  assert.throws(() => re.tasks.start(re.draft(old)), /busy/);
  re.start(next);
  re.final(next, "completed", answer("different"));
  assert.equal(old.answer, "complete");
  assert.equal(next.answer, "different");
});

test("Codex: cancel interrupts only the owned turn, completion requires official terminal status", async (t) => {
  const v = vault(t);
  await v.tasks.check();
  const a = v.tasks.start(v.draft());
  await drain();
  v.start(a);
  v.tasks.cancel(a);
  v.tasks.cancel(a);
  assert.equal(a.state, "cancelling");
  assert.equal(v.count("turn/interrupt"), 1);
  assert.deepEqual(v.calls.find((c) => c.method === "turn/interrupt").p, {
    threadId: a.threadId,
    turnId: a.turnId,
  });
  v.final(a, "interrupted", answer("not a result"));
  assert.equal(a.state, "cancelled");
  assert.equal(a.answer, undefined);
  const b = v.tasks.start(v.draft());
  v.tasks.cancel(b);
  await drain();
  assert.equal(b.state, "cancelled");
  assert.equal(v.count("turn/start"), 1);
});

test("Codex: an approval waits for a user decision, never auto-accepts, and can be denied or cancelled", async (t) => {
  const v = vault(t);
  await v.tasks.check();
  const a = v.tasks.start(v.draft());
  await drain();
  v.start(a);
  const command = { command: "Get-Content './sample.md'", reason: "read", itemId: "a" };
  v.send(a, "item/commandExecution/requestApproval", command, 77);
  assert.equal(a.state, "waiting");
  assert.equal(v.responses.length, 0);
  v.approvals[0].resolve(true);
  v.approvals[0].resolve(true);
  assert.deepEqual(v.responses, [{ id: 77, params: { decision: "accept" } }]);
  v.send(a, "item/fileChange/requestApproval", {}, 78);
  assert.equal(v.approvals[1].canAllow, false);
  v.approvals[1].resolve(false);
  assert.equal(v.responses[1].params.decision, "decline");
  v.send(a, "item/permissions/requestApproval", {}, 79);
  v.tasks.cancel(a);
  assert.deepEqual(v.responses[2].params.permissions, {});
  v.final(a, "interrupted", null);
  assert.equal(a.state, "cancelled");
});

test("Codex: failed turn, missing final, ordinary usage limit and invalid source cannot claim success", async (t) => {
  const v = vault(t);
  await v.tasks.check();
  const a = v.tasks.start(v.draft());
  await drain();
  v.start(a);
  v.final(a, "failed");
  assert.equal(a.state, "failed");
  assert.equal(a.answer, undefined);
  const b = v.tasks.start(v.draft());
  await drain();
  v.start(b);
  v.final(b, "completed", answer("no", "partial_answer"));
  await drain();
  assert.equal(b.state, "ended");
  assert.equal(b.error, "noAnswer");
  assert.equal(b.answer, undefined);
  v.limit(false);
  const c = v.tasks.start(v.draft());
  await drain();
  assert.equal(c.error, "quota");
  v.host.readNote = async () => {
    throw new CodexError("invalid");
  };
  const d = v.tasks.start(v.draft());
  await drain();
  assert.equal(d.error, "invalid");
  assert.equal(v.count("turn/start"), 2);
  assert.equal(finalAnswer([answer("old", null)]).text, "old");
  assert.equal(finalAnswer([answer("intro", null), { id: "1", type: "commandExecution" }]), undefined);
});

test("Codex: connection loss reads the original turn, never creates a replacement", async (t) => {
  const v = vault(t);
  await v.tasks.check();
  const a = v.tasks.start(v.draft());
  await drain();
  v.start(a);
  v.threads.get(a.threadId)[0] = { id: a.turnId, status: "completed", items: [answer("restored")] };
  v.lost();
  await drain();
  assert.equal(a.state, "completed");
  assert.equal(a.answer, "restored");
  assert.equal(v.count("turn/start"), 1);
  assert.equal(v.count("thread/turns/list"), 1);
  const b = v.tasks.start(v.draft());
  await drain();
  v.start(b);
  v.tasks.shutdown();
  const re = vault(t, v.rows());
  await re.tasks.check();
  assert.equal(re.tasks.list()[0].state, "unknown");
  assert.equal(re.count("turn/start"), 0);
});

test("Codex: account, workspace and vault isolation, no API key fallback", async (t) => {
  const v = vault(t);
  await v.tasks.check();
  const a = v.tasks.start(v.draft());
  await drain();
  v.start(a);
  v.final(a);
  v.user("second");
  await v.tasks.check();
  assert.equal(v.tasks.list().length, 0);
  assert.throws(() => v.tasks.start(v.draft(a)), /account/);
  await assert.rejects(v.tasks.refresh(a), /account/);
  const other = vault(t, v.rows(), "/elsewhere");
  await other.tasks.check();
  assert.equal(other.tasks.list().length, 0);
  await assert.rejects(account({ request: async () => ({ account: null }) }), /signIn/);
  await assert.rejects(account({ request: async () => ({ account: { type: "apiKey" } }) }), /provider/);
  const limited = await account({
    request: async (m) =>
      m === "account/read" ? { account: { type: "chatgpt" }, userId: "a" } : { accountId: "ws", ordinaryUsageAllowed: null },
  });
  assert.equal(limited.allowed, null);
  const noServer = new CodexTasks(v.host, async () => {
    throw new CodexError("missing");
  });
  await assert.rejects(noServer.check(), /missing/);
  noServer.shutdown();
});

test("Codex: paginated lookup matches the exact turn and no-phase fallback stays conservative", async () => {
  const entries = [
    { id: "two", items: [msg("2"), answer("second")] },
    { id: "one", items: [msg("1"), answer("first")] },
  ];
  assert.equal(matchTurn(entries, { id: "1" }).id, "one");
  assert.equal(matchTurn(entries, { id: "3", turnId: "three" }), undefined);
  const channel = {
    request: async (_, p) => (p.cursor ? { data: [entries[1]] } : { data: [entries[0]], nextCursor: "older" }),
  };
  assert.equal((await readTurn(channel, { threadId: "t", turnId: "one" })).items[1].text, "first");
});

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
    id = "a376a6f8-b4d0-4d21-be5f-cc18b8c0b620";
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

test("Manual dispatch distinguishes all four clipboard/queue outcomes", async () => {
  const prev = Object.getOwnPropertyDescriptor(globalThis, "navigator");
  try {
    for (const copy of [false, true])
      for (const queue of [false, true]) {
        globalThis.__notices = [];
        Object.defineProperty(globalThis, "navigator", {
          value: {
            clipboard: {
              writeText: async () => {
                if (!copy) throw Error("busy");
              },
            },
          },
          configurable: true,
        });
        const app = {
          vault: {
            configDir: ".obsidian",
            adapter: {
              exists: async () => false,
              write: async () => {
                if (!queue) throw Error("read only");
              },
            },
          },
        };
        const ok = await dispatchNodesToBot(app, { id: "other", name: "Other" }, ["note.md"], "task", "en");
        assert.equal(!!ok, copy || queue);
        assert.equal(
          globalThis.__notices[0],
          "Other · " +
            (copy ? "Copied" : "Copy failed") +
            " · " +
            (queue ? "Added to manual queue" : "Could not save to manual queue")
        );
      }
  } finally {
    if (prev) Object.defineProperty(globalThis, "navigator", prev);
    else delete globalThis.navigator;
  }
});

test("Codex UI translations cover all supported languages", () => {
  const keys = [...fs.readFileSync(path.join(root, "src/codexI18n.ts"), "utf8").matchAll(/^\s+(\w+):\s*\[/gm)].map(
    (m) => m[1]
  );
  assert.ok(keys.length >= 45);
  for (const lang of ["zh", "en", "ja", "ko", "de", "fr", "es", "pt"])
    for (const key of keys) assert.ok(mod.cx(lang, key)?.trim(), lang + " " + key);
});

test("An early turn notification cannot steal an acknowledged turn ID", async (t) => {
  const v = vault(t);
  await v.tasks.check();
  const rpc = v.wire.request;
  let task;
  v.wire.request = async (method, p) => {
    const r = await rpc(method, p);
    if (method === "turn/start") {
      v.send(task, "turn/started", { turn: { id: "stale", status: "inProgress" } });
      v.send(task, "turn/completed", { turn: { id: "stale", status: "completed", items: [answer("wrong")] } });
      v.send(task, "turn/started", { turn: { id: r.turn.id, status: "inProgress" } });
    }
    return r;
  };
  task = v.tasks.start(v.draft());
  await drain();
  assert.equal(task.state, "accepted");
  assert.equal(task.turnId, "turn-1");
  v.final(task);
  assert.equal(task.answer, "complete");
  assert.equal(v.count("turn/start"), 1);
});

test("Opening a local thread waits for this plugin to release the writer, without interrupting another job", async (t) => {
  const v = vault(t);
  await v.tasks.check();
  const events = [];
  let confirmExit;
  v.wire.close = () =>
    new Promise((resolve) => {
      events.push("closing");
      confirmExit = resolve;
    });
  v.host.openExternal = (url) => events.push(url);
  const a = v.tasks.start(v.draft()),
    b = v.tasks.start(v.draft());
  await drain();
  v.start(a);
  v.start(b);
  v.final(a);
  await assert.rejects(v.tasks.openThread(a), /finishFirst/);
  assert.deepEqual(events, []);
  v.final(b);
  const open = v.tasks.openThread(a);
  await drain();
  assert.deepEqual(events, ["closing"]);
  confirmExit();
  await open;
  assert.deepEqual(events, ["closing", "codex://threads/" + a.threadId]);
  assert.equal(v.count("turn/interrupt"), 0);
  assert.equal(v.count("turn/start"), 2);
  assert.equal(mod.rpcError("thread example already has an active writer").key, "writer");
});

test("Separate local cache survives reload, deleted history and note rename without a turn", async (t) => {
  const v = vault(t),
    cache = new Map();
  v.host.saveAnswer = (job) => cache.set(job.id, job.answer);
  await v.tasks.check();
  const job = v.tasks.start(v.draft());
  await drain();
  v.start(job);
  const text = "多段答复\n".repeat(1200);
  v.final(job, "completed", answer(text));
  v.tasks.rename("A.md", "renamed.md");
  assert.equal(v.rows()[0].answer, undefined);
  const re = vault(t, v.rows());
  re.host.readAnswer = (entry) => cache.get(entry.id);
  await re.tasks.check();
  const [restored] = re.tasks.list();
  assert.equal(restored.paths[0], "renamed.md");
  re.tasks.hydrate(restored);
  assert.equal(restored.answer, text);
  await re.tasks.refresh(restored);
  assert.equal(restored.answer, text);
  assert.equal(re.count("turn/start"), 0);
  re.user("other");
  await re.tasks.check();
  re.tasks.hydrate(restored);
  assert.equal(restored.answer, undefined);
});

test("RPC timeout stays unknown until history exposes the original user message", async (t) => {
  const v = vault(t);
  await v.tasks.check();
  const rpc = v.wire.request;
  v.wire.request = async (method, p) => {
    const r = await rpc(method, p);
    if (method === "turn/start") throw new CodexError("disconnected");
    if (method === "thread/turns/list" && r.data[0]?.status === "inProgress") return { data: [] };
    return r;
  };
  const d = v.draft(),
    job = v.tasks.start(d);
  await drain();
  assert.equal(job.state, "unknown");
  assert.equal(job.turnId, undefined);
  const recorded = v.threads.get(job.threadId)[0];
  recorded.status = "completed";
  recorded.items.push(answer("from history"));
  await v.tasks.refresh(job);
  assert.equal(job.answer, "from history");
  assert.equal(job.turnId, recorded.id);
  assert.equal(v.tasks.start(d), job);
  assert.equal(v.count("turn/start"), 1);
});

test("Storage unavailable stops before submission, zero turns and no fallback", async (t) => {
  const v = vault(t);
  await v.tasks.check();
  v.host.writeLocal = () => {
    throw Error("full");
  };
  const job = v.tasks.start(v.draft());
  await drain();
  assert.equal(job.state, "failed");
  assert.equal(job.error, "storage");
  assert.equal(v.count("turn/start"), 0);
});

test("A matching credential is stopped before note text reaches the runtime", async (t) => {
  const v = vault(t);
  await v.tasks.check();
  v.host.readNote = async () => ["password", "example-only"].join(" = ");
  const task = v.tasks.start(v.draft());
  await drain();
  assert.equal(task.error, "sensitive");
  assert.equal(v.count("thread/start"), 0);
  assert.equal(v.count("turn/start"), 0);
  assert.ok(!JSON.stringify(v.rows()).includes("example-only"));
});

test("History queries never accept the latest answer from another turn", async () => {
  const legacy = {
    request: async (method, p) => {
      if (method === "thread/turns/list") throw new CodexError("incompatible", -32601);
      assert.deepEqual(p, { threadId: "t1", includeTurns: true });
      return {
        thread: {
          id: "t1",
          turns: [
            { id: "old", items: [answer("old result")] },
            { id: "latest", items: [answer("other result")] },
          ],
        },
      };
    },
  };
  const old = await readTurn(legacy, { threadId: "t1", turnId: "old" });
  assert.equal(finalAnswer(old.items).text, "old result");
  assert.equal(await readTurn(legacy, { threadId: "t1", turnId: "missing" }), undefined);
});

test("Denial of ordinary usage, a non-OpenAI provider and unsafe sandbox mode all stop dispatch", async (t) => {
  for (const invalid of [
    { modelProvider: "custom" },
    { sandbox: { type: "dangerFullAccess" } },
    { sandbox: { type: "readOnly", networkAccess: true } },
  ]) {
    const v = vault(t);
    await v.tasks.check();
    const rpc = v.wire.request;
    v.wire.request = async (method, p) => {
      const response = await rpc(method, p);
      return method === "thread/start" ? { ...response, ...invalid } : response;
    };
    const tsk = v.tasks.start(v.draft());
    await drain();
    assert.equal(tsk.state, "failed");
    assert.equal(v.count("turn/start"), 0);
  }
});

function pauseRpc(v, method) {
  const original = v.wire.request;
  let release;
  const gate = new Promise((done) => { release = done; });
  v.wire.request = async (m, p) => {
    const result = await original(m, p);
    if (m === method) await gate;
    return result;
  };
  return release;
}

async function parentTask(t) {
  const v = vault(t);
  await v.tasks.check();
  const first = v.tasks.start(v.draft());
  await drain();
  v.start(first);
  v.final(first);
  await v.tasks.openThread(first);
  return { v, first };
}

for (const follow of [false, true]) {
  test("R05 A1: " + (follow ? "resume" : "start") + " verifies the confirmed user and workspace before sending", async (t) => {
    for (const change of ["user", "workspace", "silent", "sign-out", "transient", "unavailable"]) {
      const { v, first } = follow ? await parentTask(t) : { v: vault(t) };
      await v.tasks.check();
      const pending = pauseRpc(v, follow ? "thread/resume" : "thread/start");
      const before = v.count("turn/start");
      const owner = v.tasks.current.key;
      const job = v.tasks.start(v.draft(first));
      await drain();
      if (change === "workspace" || change === "silent") v.workspace("other");
      else if (change === "sign-out") v.user(null);
      else if (change === "unavailable") v.workspace(undefined);
      else v.user("other");
      if (change !== "silent" && change !== "unavailable") v.send(job, "account/updated");
      if (change === "transient") v.user("first");
      pending();
      await drain();
      assert.equal(v.count("turn/start"), before, change);
      assert.equal(job.state, "failed");
      assert.ok(["account", "signIn", "unavailable"].includes(job.error));
      assert.equal(job.owner, owner);
      if (v.tasks.current?.key !== owner) assert.deepEqual(v.tasks.list(), []);
      v.user("first");
      v.workspace("ws");
      await v.tasks.check();
      assert.ok(v.tasks.list().includes(job));
      const retry = v.tasks.start(v.draft(first));
      await drain();
      assert.equal(v.count("turn/start"), before + 1);
      v.final(retry);
    }
  });
}

test("R05 A1: a stale account response cannot reveal a previous result after sign-out", async (t) => {
  const { v, first } = await parentTask(t);
  const unlock = pauseRpc(v, "account/rateLimits/read");
  const read = v.tasks.check().catch((e) => e.key);
  await drain();
  v.user(null);
  v.send(first, "account/updated");
  assert.deepEqual(v.tasks.list(), []);
  unlock();
  await read;
  await drain();
  assert.equal(v.tasks.current, undefined);
  await assert.rejects(v.tasks.openThread(first), /account/);
});

test("R05 A2: title, body, request and follow-up use the same guard, preserving normal Markdown", async (t) => {
  const fake = ["sk", "fictionalvalue99"].join("-");
  for (const location of ["title", "request", "body", "follow"]) {
    const { v, first } = location === "follow" ? await parentTask(t) : { v: vault(t) };
    await v.tasks.check();
    v.host.readNote = async () => location === "body" ? fake : "普通内容";
    const d = v.draft(first);
    if (location === "title") d.paths = ["inside/" + fake + ".md"];
    if (location === "request" || location === "follow") d.request = fake;
    const before = v.count("turn/start");
    const job = v.tasks.start(d);
    await drain();
    assert.equal(job.error, "sensitive", location);
    assert.equal(v.count("turn/start"), before);
  }
  const v = vault(t);
  await v.tasks.check();
  const paths = ["Private/预算 2026-09.md", "Private/Minutes-v2.04 (A).md"];
  const reads = [];
  v.host.readNote = async (p) => { reads.push(p); return "# 会议 20:50\n- [ ] Process [[July]] **99**"; };
  v.tasks.start({ ...v.draft(), paths, request: "在 Q3 report 中汇总 25.5% 和 48 个项目" });
  await drain();
  const text = v.calls.find((c) => c.method === "turn/start").p.input[0].text;
  assert.doesNotMatch(text, /Private|vault|unselected/i);
  assert.match(text, /Minutes-v2\.04/);
  assert.deepEqual(reads, paths);
});

test("R05 B1: a restart before turn submission frees the original thread without replaying the request", async (t) => {
  const { v, first } = await parentTask(t);
  const unlock = pauseRpc(v, "thread/resume");
  const draft = v.draft(first);
  v.tasks.start(draft);
  await drain();
  const crash = v.rows();
  assert.equal(crash[0].state, "connecting");
  v.tasks.shutdown();
  unlock();
  const re = vault(t, crash);
  await re.tasks.check();
  const [stopped, parent] = re.tasks.list();
  assert.equal(stopped.state, "cancelled");
  assert.equal(re.count("turn/start"), 0);
  assert.equal(re.tasks.start({ ...draft, parent }), stopped);
  re.tasks.start(re.draft(parent));
  await drain();
  assert.equal(re.count("turn/start"), 1);
  assert.equal(v.count("turn/start"), 1);
});

test("R05 B1: interrupted submission and accepted turn reconcile by id, never by latest answer", async (t) => {
  for (const accepted of [false, true]) {
    const { v, first } = await parentTask(t);
    const unlock = accepted ? () => {} : pauseRpc(v, "turn/start");
    const job = v.tasks.start(v.draft(first));
    await drain();
    if (accepted) v.start(job);
    const crash = v.rows();
    const turns = v.threads.get(first.threadId);
    v.tasks.shutdown();
    unlock();
    const re = vault(t, crash);
    re.threads.set(first.threadId, turns);
    await re.tasks.check();
    const [pending, parent] = re.tasks.list();
    assert.equal(pending.state, "unknown");
    await re.tasks.refresh(pending);
    assert.throws(() => re.tasks.start(re.draft(parent)), /busy/);
    turns[1].status = "completed";
    turns[1].items.push(answer("resumed"));
    turns.push({ id: "unrelated", status: "completed", items: [answer("wrong")] });
    await re.tasks.refresh(pending);
    assert.equal(pending.answer, "resumed");
    assert.equal(pending.turnId, turns[1].id);
    assert.equal(re.count("turn/start"), 0);
    assert.equal(v.count("turn/start"), 2);
  }
});

test("R05 B2: terminal without a final text can be continued and queried, without using commentary", async (t) => {
  const v = vault(t);
  await v.tasks.check();
  const task = v.tasks.start(v.draft());
  await drain();
  v.start(task);
  const rec = v.threads.get(task.threadId)[0];
  rec.status = "completed";
  rec.items.push(answer("draft", "partial_answer"));
  v.final(task, "completed", answer("comment", "commentary"));
  await drain();
  await v.tasks.refresh(task);
  assert.equal(mod.isFinal(task.state), true);
  assert.equal(task.error, "noAnswer");
  assert.equal(task.answer, undefined);
  assert.equal(v.count("turn/start"), 1);
  const next = v.tasks.start(v.draft(task));
  await drain();
  assert.equal(v.count("turn/start"), 2);
  assert.equal(next.threadId, task.threadId);
  rec.items.push(answer("full", "final_answer", "actual"));
  await v.tasks.refresh(task);
  assert.equal(task.answer, "full");
  assert.equal(task.itemId, "actual");
  assert.equal(v.count("turn/start"), 2);
});

test("R05 B3: cancelling during resume waits for late writer acquisition and exit before desktop handoff", async (t) => {
  const { v, first } = await parentTask(t);
  const events = [];
  const unlock = pauseRpc(v, "thread/resume");
  v.wire.close = async () => { await drain(); events.push("exit"); };
  v.host.openExternal = () => events.push("desktop");
  const job = v.tasks.start(v.draft(first));
  await drain();
  v.tasks.cancel(job);
  const opened = v.tasks.openThread(first);
  await drain();
  const premature = events.slice();
  unlock();
  await opened;
  assert.deepEqual(premature, []);
  assert.deepEqual(events, ["exit", "desktop"]);
  assert.equal(job.state, "cancelled");
  assert.equal(v.count("turn/start"), 1);
  assert.equal(v.count("turn/interrupt"), 0);
});

test("R05 B3: a cancelled resume cannot close another task's shared writer", async (t) => {
  const { v, first } = await parentTask(t);
  const other = v.tasks.start(v.draft());
  const unlock = pauseRpc(v, "thread/resume");
  const job = v.tasks.start(v.draft(first));
  await drain();
  v.tasks.cancel(job);
  unlock();
  await drain();
  await assert.rejects(v.tasks.openThread(first), /finishFirst/);
  v.final(other);
  await v.tasks.openThread(first);
  assert.equal(other.answer, "complete");
  assert.equal(v.count("turn/start"), 2);
});

test("R05 B4: a desktop turn on a released plugin thread reaches the watcher, late plugin events do not", async (t) => {
  const { v, first } = await parentTask(t);
  const signals = [];
  const watcher = new mod.CodexSessionWatcher(
    { vault: { getMarkdownFiles: () => [], adapter: { getBasePath: () => "/vault" } } },
    (sig) => signals.push(sig.state), () => [], () => "en", (id, turn) => v.tasks.ownsThread(id, turn)
  );
  const file = { sessionId: "rollout", eventCount: 0, cwd: "" };
  const line = (type, turn_id) => JSON.stringify({ type: "event_msg", payload: { type, turn_id } });
  watcher.processLines(file, [
    JSON.stringify({ type: "session_meta", payload: { id: first.threadId, originator: "bigbboy_agent_pulse_ui" } }),
    line("task_started", first.turnId), line("request_approval"), line("task_complete", first.turnId),
  ]);
  assert.deepEqual(signals, []);
  watcher.processLines(file, [line("task_started", "desktop-1"), line("request_approval")]);
  watcher.processLines(file, [line("task_complete", first.turnId), line("task_complete", "desktop-1")]);
  assert.deepEqual(signals, ["waiting", "complete"]);
  watcher.processLines(file, [line("request_approval", first.turnId), line("task_complete", first.turnId)]);
  assert.deepEqual(signals, ["waiting", "complete"]);
  const next = v.tasks.start(v.draft(first));
  await drain();
  watcher.processLines(file, [line("task_started", next.turnId), line("approval"), line("task_complete", next.turnId)]);
  assert.equal(signals.length, 2);
  watcher.processLines({sessionId: "foreign", eventCount: 0, cwd: ""}, [line("task_complete", "other")]);
  assert.equal(signals.length, 3);
});

function observeUi(t, v) {
  const status = { setText(text) { this.text = text; }, setAttribute() {}, show() {}, hide() {} };
  const renderer = new mod.CodexJellyfishRenderer();
  const signals = [], clicks = [], notices = [];
  globalThis.__noticeInstances = notices;
  const ui = Object.assign(Object.create(mod.CodexUI.prototype), {
    tasks: v.tasks, status, decisions: new Set(), notices: new Map(), notified: new WeakMap(),
    s: (k) => mod.cx("en", k),
    present: (page) => clicks.push(page.task.id),
    emit: (sig) => { signals.push(sig); renderer.ingestSignal(sig); },
  });
  const changed = v.host.changed;
  v.host.changed = (task) => { changed(task); ui.changed(task); };
  v.host.activity = (task) => ui.activity(task);
  t.after(() => { ui.close(); delete globalThis.__noticeInstances; });
  return { ui, signals, status, renderer, clicks, notices };
}

test("R05 C1: foreground eye selection never swallows another job's clickable terminal notice", async (t) => {
  for (const [older, newer, reverse] of [["failed", "completed"], ["completed", "failed"], ["interrupted", "completed", true]]) {
    const v = vault(t);
    await v.tasks.check();
    const obs = observeUi(t, v);
    const a = v.tasks.start({ ...v.draft(), paths: ["one.md"] });
    const b = v.tasks.start({ ...v.draft(), paths: ["two.md"] });
    await drain();
    v.start(a);
    v.start(b);
    const [x, y] = reverse ? [b, a] : [a, b];
    v.final(x, reverse ? newer : older);
    assert.equal(obs.signals.at(-1).taskId, y.id);
    assert.equal(obs.notices.length, 1);
    v.final(y, reverse ? older : newer);
    v.final(x, "completed");
    v.host.changed(y);
    assert.equal(obs.notices.length, 2);
    for (const n of obs.notices) {
      assert.ok(!n.hidden);
      n.noticeEl.dispatchEvent(new Event("click"));
    }
    assert.deepEqual(obs.clicks, [x.id, y.id]);
    v.user("second");
    await v.tasks.check();
    assert.ok(obs.notices.every((n) => n.hidden));
  }
});

test("R05 C2: real deltas keep eye and note targets active beyond 25 and 60 seconds without new history", async (t) => {
  t.mock.timers.enable({apis: ["Date", "setTimeout"], now: 100000});
  const v = vault(t);
  await v.tasks.check();
  const { renderer, signals } = observeUi(t, v);
  let writes = 0;
  const save = v.host.writeLocal;
  v.host.writeLocal = (rows) => { writes++; save(rows); };
  const task = v.tasks.start(v.draft());
  await drain();
  v.start(task);
  const step = () => renderer.step({
    nowMs: Date.now(), perfNow: Date.now(), width: 900, height: 600, graphScale: 1, isDarkTheme: false,
    coords: new Map([["A.md", {x: 300, y: 260}], ["B.md", {x: 480, y: 310}]]),
  });
  const delta = () => v.send(task, "item/agentMessage/delta", {itemId: "result", delta: "字"});
  delta();
  const initial = [writes, task.timeline.length, renderer.history.length];
  for (let sec = 1; sec <= 90; sec++) {
    t.mock.timers.tick(1000);
    for (let i = 0; i < 20; i++) delta();
    step();
    assert.equal(renderer.hasAlert, false, "stall at " + sec);
    assert.equal(renderer.targets.size, 2);
  }
  assert.deepEqual([writes, task.timeline.length, renderer.history.length], initial);
  assert.ok(signals.length < 50);
  t.mock.timers.tick(26000);
  step();
  assert.equal(renderer.hasAlert, true);
  delta();
  step();
  assert.equal(renderer.hasAlert, false);
  t.diagnostic(JSON.stringify({deltas:1801, signals:signals.length, stageChanges:task.timeline.length, writes, history:renderer.history.length}));
});

test("R05 C3: sustained generation beyond ten minutes still receives and saves the final answer", async (t) => {
  t.mock.timers.enable({apis: ["Date", "setTimeout"], now: 42000});
  const v = vault(t);
  await v.tasks.check();
  const task = v.tasks.start(v.draft());
  await drain();
  v.start(task);
  for(let i=0; i<735; i++) {
    t.mock.timers.tick(1000);
    v.send(task, "item/agentMessage/delta", {itemId: "result", delta: "ok"});
  }
  await drain();
  assert.equal(v.tasks.activeCount, 1);
  assert.equal(task.state, "generating");
  assert.equal(v.count("thread/turns/list"), 0);
  v.final(task, "completed", answer("settled", "final_answer", "result"));
  assert.equal(v.rows()[0].answer, "settled");
  assert.equal(v.count("turn/start"), 1);
});

test("R05 C3: real inactivity checks history and accepts a late terminal while cancellation keeps its own limit", async (t) => {
  for (const cancel of [false, true]) {
    t.mock.timers.enable({apis: ["Date", "setTimeout"], now: 54000});
    const v = vault(t);
    await v.tasks.check();
    const task = v.tasks.start(v.draft());
    await drain();
    v.start(task);
    if (cancel) v.tasks.cancel(task);
    const seconds = cancel ? 30 : 600;
    for (let i=0; i<seconds; i++) {
      t.mock.timers.tick(1000);
      v.send(task, "item/agentMessage/delta", {itemId: "result", delta: "x", turnId: cancel ? task.turnId : "foreign"});
    }
    await drain();
    assert.equal(v.count("thread/turns/list"), 1);
    assert.equal(v.count("turn/interrupt"), cancel ? 1 : 0);
    v.final(task, "completed", answer("won race"));
    assert.equal(task.state, "completed");
    assert.equal(task.answer, "won race");
    assert.equal(v.count("turn/start"), 1);
    v.tasks.shutdown();
    t.mock.timers.reset();
  }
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
    store, mutedBotIds: new Set(), streamListener: effect("SSE"), recordPhase2: effect("phase"),
    getAgents: () => settings.agents, phase1: { noteWrite: effect("write") },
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
  for (const name of ["SSE", "phase", "session", "write", "telemetry", "feedback", "relay"]) assert.ok(effects.includes(name));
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

test("R05 A1: a silent user switch inside the final quota read cannot mix two identities", async (t) => {
  const v = vault(t);
  await v.tasks.check();
  const rpc = v.wire.request;
  v.wire.request = async (method, p) => {
    const response = await rpc(method, p);
    if (method === "account/rateLimits/read" && v.count("thread/start")) v.user("another");
    return response;
  };
  const task = v.tasks.start(v.draft());
  await drain();
  assert.equal(task.error, "account");
  assert.equal(v.count("turn/start"), 0);
  assert.equal(v.tasks.current, undefined);
});

test("R05 B1: legacy connecting without a durable marker needs idle parent evidence to unlock", async (t) => {
  const {v, first} = await parentTask(t);
  const rows = v.rows();
  const interrupted = { ...rows[0], id: actionId(), parent: first.id, origin:"continue",
    turnId:undefined, answer:undefined, submission:undefined, itemId:undefined, state:"connecting",
    timeline:[{at:Date.now(),state:"connecting",event:"dispatch"}] };
  const re = vault(t, [interrupted,...rows]);
  await re.tasks.check();
  const [uncertain, old] = re.tasks.list();
  await re.tasks.refresh(uncertain);
  assert.equal(uncertain.state, "unknown");
  assert.throws(() => re.tasks.start(re.draft(old)), /busy/);
  const turns = [{id:first.turnId,status:"completed",items:[answer("prior")]},{id:"other",status:"inProgress"}];
  re.threads.set(first.threadId, turns);
  await re.tasks.refresh(uncertain);
  assert.equal(uncertain.state, "unknown");
  turns.pop();
  await re.tasks.refresh(uncertain);
  assert.equal(uncertain.state, "unmatched");
  assert.equal(uncertain.answer, undefined);
  assert.equal(re.count("turn/start"), 0);
  re.tasks.start(re.draft(old));
  await drain();
  assert.equal(re.count("turn/start"), 1);
});

test("R05 B2: history-only completion without text settles a disconnected turn and can later hydrate", async (t) => {
  const v = vault(t);
  await v.tasks.check();
  const task = v.tasks.start(v.draft());
  await drain();
  const rec = v.threads.get(task.threadId)[0];
  rec.status = "completed";
  rec.items.push(answer("unusable", "commentary"));
  v.lost();
  await drain();
  assert.equal(task.state, "ended");
  assert.equal(task.error, "noAnswer");
  rec.items.push(answer("actual"));
  await v.tasks.refresh(task);
  assert.equal(task.answer, "actual");
  assert.equal(task.state, "completed");
  assert.equal(v.count("turn/start"), 1);
});

test("R05 B3: cancelling before resume submits nothing and creates no writer", async (t) => {
  const {v, first} = await parentTask(t);
  const job = v.tasks.start(v.draft(first));
  v.tasks.cancel(job);
  await v.tasks.openThread(first);
  assert.equal(job.state,"cancelled");
  assert.equal(v.count("thread/resume"), 0);
  assert.equal(v.count("turn/start"),1);
  assert.equal(v.count("turn/interrupt"),0);
});

test("R05 C3: genuine silence receives one bounded recovery and releases the idle child", async (t) => {
  t.mock.timers.enable({apis: ["Date","setTimeout"], now: 50000});
  const v = vault(t);
  let closes = 0;
  v.wire.close = () => { closes++; };
  await v.tasks.check();
  const task = v.tasks.start(v.draft());
  await drain();
  v.start(task);
  t.mock.timers.tick(600000);
  await drain();
  assert.equal(v.count("thread/turns/list"), 1);
  assert.equal(v.tasks.activeCount, 1);
  t.mock.timers.tick(600000);
  await drain();
  assert.equal(task.state, "unknown");
  assert.equal(v.tasks.activeCount, 0);
  t.mock.timers.tick(45000);
  assert.equal(closes, 1);
  assert.equal(v.count("thread/turns/list"),1);
  assert.equal(v.count("turn/start"),1);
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

test("R05 C3: a long early delta burst cannot evict the final item before the RPC reply", async (t) => {
  const v = vault(t);
  await v.tasks.check();
  const release = pauseRpc(v, "turn/start");
  const task = v.tasks.start(v.draft());
  await drain();
  const turnId = v.threads.get(task.threadId)[0].id;
  v.send(task, "turn/started", {turn:{ id:turnId, status:"inProgress" }});
  for(let i=0; i<650; i++)
    v.send(task, "item/agentMessage/delta", {turnId,itemId:"a",delta:"fragment"});
  v.send(task,"item/completed",{turnId,item:answer("intact","final_answer","a")});
  v.send(task,"turn/completed",{turn:{id:turnId,status:"completed"}});
  release();
  await drain();
  assert.equal(task.answer, "intact");
  assert.equal(task.state, "completed");
  assert.equal(v.count("turn/start"),1);
});

test("R05 B1: an archived unacknowledged continuation can be checked after a fresh process start", async (t) => {
  const { v, first } = await parentTask(t);
  const [prior] = v.rows();
  const old = { ...prior, id:actionId(), parent:first.id, origin:"continue", turnId:undefined, answer:undefined,
    itemId:undefined, state:"connecting",submission:"sending" };
  const re=vault(t,[old,prior]);
  await re.tasks.check();
  const rpc=re.wire.request;
  re.wire.request=async(m,p)=>{
    const r=await rpc(m,p);
    if(m==="thread/read") r.thread.status={type:"notLoaded"};
    return r;
  };
  re.threads.set(first.threadId,[{id:first.turnId,status:"completed",items:[answer("earlier")]}]);
  const [pending, parent]=re.tasks.list();
  await re.tasks.refresh(pending);
  assert.equal(re.count("turn/start"),0);
  assert.equal(pending.state,"unmatched");
  re.wire.request=async(m,p)=>{
    if (m==="thread/resume") throw new CodexError("writer");
    return rpc(m,p);
  };
  const blocked=re.tasks.start(re.draft(parent));
  await drain();
  assert.equal(blocked.error,"writer");
  assert.equal(re.count("turn/start"),0);
});

test("R05 A1: official initial account/updated on a fresh wire and after idle release does not reject a stable user", async (t) => {
  t.mock.timers.enable({apis:["Date","setTimeout"],now:34000});
  const v=vault(t), rpc=v.wire.request;
  let initial=true;
  v.wire.request=async(m,p)=>{
    if(initial && m==="account/read") {
      initial=false;
      v.send({},"account/updated");
    }
    return rpc(m,p);
  };
  const a=await v.tasks.check();
  assert.equal(a.allowed,true);
  assert.ok(v.count("account/read")>=2);
  initial=true;
  assert.equal((await v.tasks.check(true)).key,a.key);
  t.mock.timers.tick(46000);
  initial=true;
  const task=v.tasks.start(v.draft());
  await drain();
  assert.equal(task.state,"submitted");
  assert.equal(v.count("turn/start"),1);
  v.final(task);
  assert.equal(task.answer,"complete");
});

test("R05 A1: mixed startup snapshots or sign-out during initial read cannot send data", async (t) => {
  const v=vault(t);
  await v.tasks.check();
  const d=v.draft();
  const rpc=v.wire.request;
  let changed=false;
  v.wire.request=async(m,p)=>{
    const response=await rpc(m,p);
    if(!changed && m==="account/read"){
      changed=true;
      v.user("another");
      v.send({}, "account/updated");
    }
    return response;
  };
  await assert.rejects(v.tasks.check(true),/account/);
  assert.throws(()=>v.tasks.start(d),/account/);
  assert.equal(v.count("turn/start"),0);
});

test("R05 A1: first login completion and its account notification can arrive in the same batch", async (t) => {
  const v=vault(t);
  v.user(null);
  await assert.rejects(v.tasks.check(),/signIn/);
  const rpc=v.wire.request;
  v.wire.request=async(m,p)=>m==="account/login/start"?
    {loginId:"test-login",authUrl:"https://auth.openai.com/"}:rpc(m,p);
  await v.tasks.signIn();
  v.user("first");
  v.send({},"account/login/completed",{loginId:"test-login",success:true});
  v.send({},"account/updated");
  await drain();
  assert.equal(v.tasks.current?.allowed,true);
  assert.equal(v.count("turn/start"),0);
});

r06Cases({ mod, vault, drain, answer, msg, botFixture, pauseRpc });

test("R09 graphs flash on a real turn/started edge, never on submission, refresh, activity or history", async t => {
  const v = vault(t);
  await v.tasks.check();
  const {ui} = observeUi(t, v);
  let hits=0;
  ui.graph = {accepted: () => hits++};
  const a=v.tasks.start(v.draft());
  await drain();
  assert.equal(hits,0);
  v.start(a);
  assert.equal(hits,1);
  v.start(a);
  v.host.changed(a);
  v.host.activity(a);
  v.final(a);
  assert.equal(hits,1);
  const b=v.tasks.start(v.draft());
  await drain();
  v.host.changed({...b,state:"accepted",timeline:[{event:"thread/history"}]});
  assert.equal(hits,1);
  v.start(b);
  assert.equal(hits,2);
  v.final(b);
});

test("R11 continuous demo and repeated demo replays cannot evict or expose real task history", t => {
  t.mock.timers.enable({apis:["Date","setTimeout"], now:100000});
  const {event,store,effects}=botFixture(t,true);
  let demo=true;
  store.cb.isTestLoopRunning=()=>demo;
  event("live","start","thinking",{is_test:false});
  for(let i=0;i<144;i++)event("sim-"+i,"start","reading");
  event("live","done","idle",{is_test:false});
  assert.equal(effects.filter(x=>x==="SSE").length,2);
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
