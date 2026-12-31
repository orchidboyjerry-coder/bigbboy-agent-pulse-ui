import test from "node:test";
import assert from "node:assert/strict";

export function r07Cases({ mod, panelVault, repairs, editorFixture, vault, drain, answer, botFixture }) {
  async function send(a, file, text = "原件答复") {
    a.ui.compose([file], false); await a.settle();
    a.click("t1p-cx-send"); await a.settle();
    const job = a.ui.tasks.rows[0]; a.v.final(job, "completed", answer(text)); await a.settle(); return job;
  }

  for (const swap of ["rename", "replace"]) test("R07-01 inbox selection survives " + swap + " without exposing replacement", async t => {
    const a = panelVault(t), f = a.make("A.md", "original"), menu = new mod.Menu();
    a.callbacks.get("file-menu")(menu, f); menu.items[1].cb(); await a.settle();
    const held = a.elements.find(e => e.text === "Send to Codex");
    assert.ok(held);
    if (swap === "rename") a.rename(f, "moved/original.md"); else a.remove(f);
    a.make("A.md", "replacement"); held.click(); await a.settle();
    const submit = a.elements.find(e => e.cls.includes("t1p-cx-send"));
    if (submit) submit.click();
    await a.settle();
    assert.equal(a.sent().length, swap === "rename" ? 1 : 0);
    if (swap === "rename") assert.match(a.sent()[0], /original/);
    assert.doesNotMatch(a.sent().join(), /replacement/);
  });

  test("R07-02 endpoint or intermediate replaced during BFS cannot be selected", async t => {
    for (const victim of ["Z.md", "k0.md"]) {
      const a = panelVault(t), x = a.make("A.md", "a"), y = a.make("Z.md", "z"), links = { "A.md": {}, "k0.md": { "Z.md": 1 } };
      for (let n = 0; n < 2050; n++) { const f = a.make("k" + n + ".md", "aux"); links[x.path][f.path] = 1 }
      a.app.metadataCache = { resolvedLinks: links }; a.ui.pair("route", [x, y]);
      a.remove(a.files.get(victim)); a.make(victim, "not selected");
      await new Promise(resolve => setTimeout(resolve, 12)); await a.settle();
      assert.equal(a.elements.filter(el => el.tag === "input").length, 0);
      assert.equal(a.sent().length, 0);
    }
  });

  const scan = async b => {
    b.app.vault.getMarkdownFiles = () => [...b.files.values()];
    b.app.vault.cachedRead = b.app.vault.read;
    b.app.metadataCache = { getFileCache: () => null, unresolvedLinks: { "A.md": { "old/B": 1 } } };
    return mod.scanVaultForRepair(b.app, []);
  };

  test("R07-03 stale YAML report, literal tabs and fenced link examples preserve all unrelated text", async t => {
    const b = repairs(t), tab = "---\nparent:\n\titem: value\nlabel: \"A\tB\"\n---\n";
    const f = b.add("A.md", tab + "正文"); const old = await scan(b);
    const table = "普通正文\n姓名\t年龄\n甲\t42\n---\n正文";
    f.body = table; assert.equal((await mod.applyAutoFixes(b.app, old, [])).fixedCount, 0); assert.equal(f.body, table);
    b.add("B.md", "dest");
    const fenced = "\n~~~md\n[[old/B]]\n~~~\n`[[old/B]]`\n    [[old/B]]\n";
    f.body = tab + "正文 [[old/B#段|显示]]" + fenced;
    const report = await scan(b), prior = f.body;
    assert.equal((await mod.applyAutoFixes(b.app, report, [])).fixedCount, 2);
    assert.equal(f.body, tab.replace("\titem", "  item") + "正文 [[B#段|显示]]" + fenced);
    assert.equal((await b.undo()).restored, 1); assert.equal(f.body, prior);
  });

  test("R07-04 concurrent repairs commit distinct undo records and serialize rollback per vault", async t => {
    const b = repairs(t), a = b.add("A.md", "A"), c = b.add("C.md", "C");
    const res = await Promise.all([b.append(a), b.append(c)]);
    assert.ok(res.every(r => r.ok)); assert.deepEqual((await b.history()).map(x => x.entries[0].path), ["A.md", "C.md"]);
    const [one, two] = await Promise.all([b.undo(), b.undo()]);
    assert.deepEqual(one.report.restored, ["C.md"]); assert.deepEqual(two.report.restored, ["A.md"]);
    assert.equal(a.body, "A"); assert.equal(c.body, "C"); assert.equal((await b.history()).length, 0);
  });

  test("R07-05 reanalysis validates current unsaved text after thread creation", async t => {
    const a = panelVault(t), f = a.make("A.md", "saved"), { e, ctx } = editorFixture(f);
    a.app.workspace.getLeavesOfType = () => [{ view: { file: f, editor: e, getMode: () => "source" } }];
    a.registry.get("codex-send-selection").editorCheckCallback(false, e, ctx); await a.settle();
    a.click("t1p-cx-send"); await a.settle();
    const p = a.ui.tasks.rows[0]; a.v.final(p, "completed", answer("one"));
    a.click("t1p-reanalyze"); await a.settle();
    const rpc = a.v.wire.request;
    a.v.wire.request = async (m, p) => { const r = await rpc(m, p); if (m === "thread/start") e.selected = "edited outside disk"; return r };
    a.click("t1p-preview-toggle"); await a.settle(); a.click("t1p-cx-send"); await a.settle();
    assert.equal(a.sent().length, 1); assert.equal(a.ui.tasks.rows[0].error, "sourceChanged");
    assert.doesNotMatch(a.sent()[0], /outside-left|other-786/);
  });

  test("R07-06 second occurrence at the original UTF-16 offset is ambiguous", async t => {
    const a = panelVault(t), file = a.make("A.md", "旧😀\n取货\nend"), text = "取货";
    const stamp = mod.sourceStamp(file.path, mod.fileKey(a.app, file), text, { file, text, from: 4 });
    assert.equal(mod.locateSelection(file.body, stamp), 4);
    file.body = "新😀\n取货\n" + file.body;
    assert.equal(mod.locateSelection(file.body, stamp), undefined);
    assert.equal((await mod.inspectSource(a.app, file, stamp)).state, "rangeLost");
  });
  for (const status of ["active", "idle"]) for (const prior of [false, true]) {
    test("R07-07 followup history gap, " + status + ", parent terminal first=" + prior, async t => {
      t.mock.timers.enable({ apis: ["setTimeout", "Date"], now: 1740000000000 });
      const v = vault(t); await v.tasks.check(); const parent = v.tasks.start(v.draft()); await drain();
      const turns = v.threads.get(parent.threadId), old = turns[0];
      old.status = "completed"; old.items.push(answer("old")); v.final(parent, "completed", answer("old")); await drain();
      let lag = true; const rpc = v.wire.request;
      v.wire.request = async (m, p) => {
        const r = await rpc(m, p);
        if (lag && m === "thread/turns/list") return { data: [old] };
        if (lag && m === "thread/read") return { thread: { ...r.thread, status: { type: status }, turns: [old] } };
        if (m === "turn/start") { await new Promise(res => setTimeout(res, 30000)); throw new mod.ResponseTimeout() }
        return r;
      };
      const job = v.tasks.start(v.draft(parent)); await drain(); const tr = turns[1];
      t.mock.timers.tick(30000); await drain(); await drain();
      assert.equal(job.state, "unknown");
      if (prior) { v.send(job, "turn/completed", { turn: old }); await drain(); await drain() }
      const fresh = answer("fresh"); tr.status = "completed"; tr.items.push(fresh);
      if (status === "active") lag = false;
      v.send(job, "item/completed", { turnId: tr.id, item: fresh });
      v.send(job, "turn/completed", { turn: { id: tr.id, status: "completed" } }); await drain(); await drain();
      if (lag) { lag = false; t.mock.timers.tick(600); await drain(); await drain() }
      assert.equal(job.state, "completed"); assert.equal(job.answer, "fresh"); assert.equal(job.turnId, tr.id);
      assert.equal(v.count("turn/start"), 2); assert.equal(parent.answer, "old");
    })
  }

  test("R07-08 desktop abort, failure and successful completion are distinct and terminal", () => {
    for (const [type, state] of [["turn_aborted", "cancelled"], ["turn_failed", "error"], ["task_complete", "complete"]]) {
      const hits = [], w = new mod.CodexSessionWatcher({ vault: { getMarkdownFiles: () => [], adapter: { getBasePath: () => "/vault" } } }, s => hits.push(s), () => [], () => "zh", () => false, () => ["A.md"]);
      const line = k => JSON.stringify({ type: "event_msg", payload: { type: k, turn_id: "d" } });
      w.processLines({ sessionId: "thread", cwd: "", eventCount: 0 }, [line("task_started"), line(type), line("task_complete")]);
      assert.deepEqual(hits.map(s => s.state), ["thinking", state]); assert.equal(hits[1].terminal, true);
      assert.equal(hits[1].taskId, "desktop:d"); assert.deepEqual(hits[1].targets, []);
      if (state !== "complete") assert.doesNotMatch(hits[1].label, /任务完成/);
    }
  });

  test("R07-09 legacy progress retains live task id and cannot steal a newer slot", t => {
    for (const mode of [false, true]) {
      const { event, active, store } = botFixture(t, mode);
      event("B", "start", "thinking"); event(undefined, "progress", "reading");
      assert.equal(active(), "B");
      event(undefined, "done", "idle"); assert.equal(active(), "B");
      event("B", "done", "idle"); assert.equal(active(), undefined);
      assert.deepEqual(store.getReplayBufferSnapshot("B").map(x => x.state), ["thinking", "reading", "idle"]);
      event("C", "start", "writing"); event("B", "progress", "coding"); assert.equal(active(), "C");
    }
  });

  test("R07 separate demo and live reads when forming implicit link candidates", t => {
    const { store, event } = botFixture(t);
    store.app.metadataCache = { resolvedLinks: {} };
    const incoming = { input_path: "Source.md" };
    const outgoing = { output_path: "Result.md" };
    event(undefined, "progress", "reading", { ...incoming, is_test: true });
    event(undefined, "progress", "writing", outgoing);
    event(undefined, "progress", "writing", outgoing);
    assert.equal(store.getMissingLinkCandidates().length, 0);
    event(undefined, "progress", "reading", incoming);
    event(undefined, "progress", "writing", outgoing);
    event(undefined, "progress", "writing", outgoing);
    assert.equal(store.getMissingLinkCandidates().length, 1);
    assert.equal(store.getMissingLinkCandidates()[0].count, 2);
  });

  test("R07-10 real parent provenance on a follow-up, no silent retransmission", async t => {
    const a = panelVault(t), f = a.make("A.md", "星港资料"), reply = "结论【S1:1|星港资料】";
    const p = await send(a, f, reply);
    a.click("Continue thread"); await a.settle(); const q = a.elements.find(e => e.tag === "textarea");
    q.value = "更多"; q.oninput(); a.click("t1p-cx-send"); await a.settle(); const task = a.ui.tasks.rows[0];
    a.v.final(task, "completed", answer(reply)); await a.settle();
    assert.equal(task.threadId, p.threadId); assert.deepEqual(task.sources, p.sources);
    assert.equal(a.sent().length, 2); assert.doesNotMatch(a.sent()[1], /<notes>|星港资料/);
    assert.ok(a.elements.some(e => e.cls.includes("t1p-artifact-action")));
    assert.equal(a.elements.find(e => e.cls === "t1p-evidence-link")["data-check"], "located");
  });

  test("R07-11 replacement cannot see or rename the old task; global history survives", async t => {
    const a = panelVault(t), f = a.make("A.md", "old"), job = await send(a, f); a.ui.panel.close(); a.remove(f);
    const other = a.make("A.md", "other"); a.ui.history(other.path); await a.settle();
    assert.ok(!a.elements.some(e => e.cls.includes("t1p-cx-row")));
    a.rename(other, "archive/B.md"); assert.equal(job.paths[0], "A.md");
    a.ui.history(); await a.settle(); assert.ok(a.elements.some(e => e.cls.includes("t1p-cx-row")));
  });

  test("R07-12 cached body search survives release and is scoped to account", async t => {
    const a = panelVault(t), job = await send(a, a.make("A.md", "first"), "虹彩海鹦");
    a.ui.panel.close(); a.ui.tasks.release(); assert.equal(job.answer, undefined);
    const search = async () => { a.ui.history(); await a.settle(); a.ui.panel.search = "虹彩"; a.ui.panel.render(); await a.settle(); return a.elements.filter(e => e.cls.includes("t1p-cx-row")).length };
    assert.equal(await search(), 1); assert.equal(job.answer, undefined);
    a.v.user("second"); assert.equal(await search(), 0); assert.equal(job.answer, undefined);
  });

  for (const name of ["记录[周一].md", "记录#1.md", "记录.MD"]) test("R07-13 special source name " + name, async t => {
    const a = panelVault(t), f = a.make(name, "unchanged");
    f.extension = name.split(".").pop();
    a.app.fileManager = { getNewFileParent: () => ({ path: "/" }) };
    Object.assign(a.app.vault, { getAllFolders: () => [], create: async (p, v) => a.make(p, v) });
    const job = await send(a, f);
    a.click("t1p-artifact-action"); await a.settle();
    const field = a.elements.find(x => x.cls === "t1p-result-name"); field.value = "统一汇总"; field.oninput();
    const save = a.elements.find(x => x.cls.includes("t1p-result-create")); assert.equal(save.disabled, false);
    save.click(); await a.settle(); assert.equal(job.artifact.path, "统一汇总.md");
    const body = a.files.get(job.artifact.path).body;
    // A percent-escaped hash opens a different note in Obsidian. Keep the
    // complete path and task navigation without introducing a phantom target.
    if (name.includes("#")) {
      assert.ok(body.includes("` " + name + " `"));
      assert.doesNotMatch(body, /%23|\[\[记录|\]\(%.+\.md\)/);
      assert.ok(body.includes("S1") && job.artifact.path === "统一汇总.md");
    } else assert.ok(body.includes("(" + encodeURIComponent(name) + ")"));
    assert.equal(f.body, "unchanged");
  });
}
