import test from "node:test";
import assert from "node:assert/strict";

export function r07Cases({ mod, repairs, botFixture }) {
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

}
