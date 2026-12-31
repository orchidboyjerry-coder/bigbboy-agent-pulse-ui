// Read only the exact completed tasks observed in this disposable vault. Never resume or run.
import { readFileSync, writeFileSync, existsSync } from "node:fs";
import { join } from "node:path";
import { Stdio, discover, account, hashId } from "../../src/codexRuntime";
import { finalAnswer } from "../../src/codexTasks";
const [dir, run, ...receipts] = process.argv.slice(2);
if (!dir.endsWith("书展 R04") || !/^[a-z0-9_-]+$/.test(run)) throw Error("Scope");
const out = join("C:\\BBP-evidence", run + ".json");
if (existsSync(out)) throw Error("Duplicate audit read");
const report = {
  utc: new Date().toISOString(),
  kind: "Official stored thread comparison. Read only.",
  checks: [],
};
async function check() {
  const candidates = await discover();
  const server = new Stdio(
    candidates[0],
    () => {},
    () => {}
  );
  try {
    report.pid = server.proc.pid;
    await server.initialize();
    const user = await account(server);
    report.account = user.plan;
    report.version = candidates[0].version;
    const pages = new Map();
    for (const receipt of receipts) {
      if (!/^[a-z0-9-]+$/.test(receipt)) throw Error("Invalid receipt name");
      const ui = JSON.parse(readFileSync(join("C:\\BBP-evidence\\ui", receipt + ".json"), "utf8"));
      const display = ui.extra;
      const record = ui.snapshot.records.find((t) => t.id === display.task_id) || ui.snapshot.records[0];
      const { id, threadId, turnId, paths } = record;
      if (!threadId || !turnId || record.state !== "completed" || !paths.every((p) => /^[^\\/:]+\.md$/.test(p)))
        throw Error("Expected an observed task");
      if (!pages.has(threadId)) {
        const meta = await server.request("thread/read", { threadId, includeTurns: false });
        if (meta.thread.id !== threadId) throw Error("Thread mismatch");
        const data = await server.request("thread/turns/list", {
          threadId,
          limit: 10,
          sortDirection: "asc",
          itemsView: "full",
        });
        pages.set(threadId, { data: data.data, more: !!data.nextCursor, ephemeral: meta.thread.ephemeral });
      }
      const page = pages.get(threadId);
      const turn = page.data.find((r) => r.id === turnId);
      if (!turn) throw Error("No matching turn");
      const item = finalAnswer(turn.items || []);
      const prompt = turn.items
        .find((i) => i.type === "userMessage")
        ?.content?.filter((c) => c.type === "text")
        .map((c) => c.text)
        .join("");
      const note = readFileSync(join(dir, paths[0]), "utf8");
      const match = prompt?.startsWith("[BBP:" + id + "]\n");
      report.checks.push({
        receipt,
        id,
        threadId,
        turnId,
        itemId: item?.id,
        phase: item?.phase,
        status: turn.status,
        inputMarkerMatches: !!match,
        selectedTextPresent: prompt?.includes(JSON.stringify(note)),
        sourceSha256: hashId(note),
        notes: paths.map((file) => {
          const body = readFileSync(join(dir, file), "utf8");
          return {
            file,
            bytes: Buffer.byteLength(body),
            hash: hashId(body),
            included: prompt?.includes(JSON.stringify(body)),
          };
        }),
        userMessages: turn.items.filter((i) => i.type === "userMessage").length,
        terminalBytes: item?.text ? Buffer.byteLength(item.text) : 0,
        officialSha256: item?.text ? hashId(item.text) : null,
        uiSha256: hashId(display.answer),
        exact: !!item?.text && item.text === display.answer,
        sameItem: record.itemId === item?.id,
        toolCalls: turn.items.filter((i) =>
          ["commandExecution", "mcpToolCall", "dynamicToolCall"].includes(i.type)
        ).length,
        totalThreadTurns: page.data.length,
        otherPages: page.more,
        persisted: !page.ephemeral,
      });
    }
  } finally {
    server.close();
  }
}
check()
  .catch((e) => {
    report.error = e.key || e.message?.slice(0, 60) || e.name;
    process.exitCode = 1;
  })
  .finally(() => {
    report.end = new Date().toISOString();
    writeFileSync(out, JSON.stringify(report, null, 2), { flag: "wx" });
  });
