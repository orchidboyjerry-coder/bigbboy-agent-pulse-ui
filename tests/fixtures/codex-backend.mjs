// Opt-in integration for a disposable Windows test vault. No UI and no mock App Server.
// Bundle with esbuild for a JS test host. Never imported by the plugin, never run by npm test.
import { existsSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { tmpdir } from "node:os";
import { CodexTasks, actionId, isFinal, readTurn, finalAnswer } from "../../src/codexTasks";
import { discover, Stdio, account, hashId, CodexError } from "../../src/codexRuntime";
import { getRuntimeStrings } from "../../src/i18n";

const [cwd, folder, mode] = process.argv.slice(2);
const primary = "周末书展.md",
  read = (p) => readFileSync(join(cwd, p), "utf8");
if (!cwd.endsWith("书展 R04") || !["review", "follow", "recover", "cancel-read"].includes(mode))
  throw Error("Specify isolated scope");
const sample = read(primary);
if (hashId(sample) !== "d9948a3efc16f14e3d1102d96128a2e4cc0cba8fe41433645b24daa175bcfd18")
  throw Error("Unexpected synthetic input");
const file = join(folder, "backend-" + mode + ".json");
if (existsSync(file)) throw Error("Do not resubmit this integration");
const output = {
  scope: "Non-UI production engine integration. Excludes GUI acceptance.",
  mode,
  begin: new Date().toISOString(),
  calls: [],
  events: [],
  approvals: 0,
};
const put = () => writeFileSync(file, JSON.stringify(output, null, 2));
writeFileSync(file, JSON.stringify(output), { flag: "wx" });
const prior = () => JSON.parse(readFileSync(join(folder, "backend-review.json"), "utf8"));
const current = async () => {
  const runtime = (await discover())[0];
  const c = new Stdio(
    runtime,
    () => {},
    () => {}
  );
  try {
    await c.initialize();
    const a = await account(c);
    output.acct = { plan: a.plan, allowed: a.allowed, version: runtime.version };
    const sources =
      mode === "cancel-read"
        ? [JSON.parse(readFileSync(join(folder, "cancel-sample.json"), "utf8")).events.at(-1)]
        : [prior().record, JSON.parse(readFileSync(join(folder, "backend-follow.json"), "utf8")).record];
    output.history = [];
    for (const source of sources) {
      const { threadId, turnId } = source;
      if (!threadId || !turnId) throw Error("No verified IDs");
      const turn = await readTurn(c, source);
      const final = finalAnswer(turn?.items || []);
      const msg = turn?.items?.find((i) => i.type === "userMessage");
      const text =
        msg?.content
          ?.filter((x) => x.type === "text")
          .map((x) => x.text)
          .join("") || "";
      output.history.push({
        threadId,
        turnId,
        matched: turnId === turn?.id,
        state: turn?.status,
        phase: final?.phase,
        itemId: final?.id,
        bodyBytes: final ? Buffer.byteLength(final.text) : 0,
        bodyMatches: final?.text === source.answer && !!source.answer,
        answerSha256: final ? hashId(final.text) : undefined,
        tagged: text.startsWith("[BBP:" + source.id + "]"),
        includesNote: text.includes(JSON.stringify(sample)),
        toolCount: turn?.items.filter((i) => i.type === "commandExecution").length,
      });
    }
  } finally {
    c.close();
  }
};
async function run() {
  const follow = mode === "follow";
  const main = follow ? prior() : null;
  const noteIds = [primary, "地图指引.md"];
  const before = join(folder, "discovery-before.json");
  let id = actionId();
  if (!follow && existsSync(before)) {
    const prior = JSON.parse(readFileSync(before, "utf8"));
    if (prior.error !== "missing" || prior.sentAt || prior.calls.length || prior.events.length || !prior.task_id) {
      throw Error("Original status uncertain");
    }
    id = prior.task_id;
  }
  output.task_id = id;
  const index = join(tmpdir(), "BBP-R04-test-local-index.json");
  if (!follow && existsSync(index)) throw Error("Never repeat the real sample");
  const store = follow ? JSON.parse(readFileSync(index, "utf8")) : [];
  let engine;
  let resolve;
  const done = new Promise((res) => (resolve = res));
  let a;
  const dial = async (onEvent, onLost) => {
    const runtime = (await discover())[0];
    const c = new Stdio(
      runtime,
      (f) => {
        const p = f.params;
        if (
          ["thread/started", "turn/started", "item/started", "item/completed", "turn/completed"].includes(f.method)
        ) {
          output.events.push({
            at: new Date().toISOString(),
            method: f.method,
            threadId: p.threadId || p.thread?.id,
            turnId: p.turnId || p.turn?.id,
            itemId: p.item?.id,
            kind: p.item?.type,
            phase: p.item?.phase,
            status: p.turn?.status,
            publicMessageDigest: p.item?.type === "agentMessage" ? hashId(p.item.text) : undefined,
          });
        }
        if (f.method === "item/agentMessage/delta") output.deltaCount = (output.deltaCount || 0) + 1;
        onEvent(f);
      },
      onLost
    );
    await c.initialize();
    return {
      runtime,
      wire: {
        request: async (method, p) => {
          output.calls.push({ at: new Date().toISOString(), method });
          if (method === "turn/start") {
            if (output.calls.filter((x) => x.method === method).length > 1) throw Error("Duplicate");
            output.sentAt = new Date().toISOString();
            output.promptDigest = hashId(p.input[0].text);
            put();
          }
          return c.request(method, p);
        },
        reply: (id, r) => c.reply(id, r),
        close: () => c.close(),
      },
    };
  };
  engine = new CodexTasks(
    {
      cwd,
      readLocal: () => store,
      writeLocal: (rows) => writeFileSync(index, JSON.stringify(rows)),
      readNote: async (p) => {
        if (follow || !noteIds.includes(p)) throw Error("Out of scope read");
        const data = read(p);
        (output.read ||= []).push({ path: p, sha256: hashId(data), bytes: Buffer.byteLength(data) });
        return data;
      },
      changed: (t) => {
        if (!t) return;
        const { owner, vault, ...publicRecord } = t;
        output.record = publicRecord;
        put();
        if (isFinal(t.state) || t.state === "unknown") resolve();
      },
      approve: (_, a) => {
        output.approvals++;
        a.resolve(false);
      },
      language: () => "zh",
      preferred: () => undefined,
      openExternal: () => {
        throw Error("No sign-in automation");
      },
    },
    dial
  );
  let timer;
  try {
    a = await engine.check();
    output.acct = { plan: a.plan, allowed: a.allowed, version: engine.runtime?.version };
    if (follow) {
      const parent = main.record;
      if (!parent?.threadId || parent.state !== "completed" || engine.list()[0]?.id !== parent.id)
        throw Error("No matching parent");
    }
    const question = follow
      ? "沿用原书展复盘的上下文，只回复原批次号、校验词、待签字站名和预约合计。不要重读文件。"
      : "请用中文概括主要发现与下次计划，列出批次和校验词，计算预约、到场、问卷合计和总到场率（保留两位百分数），指出交接说明和表格的矛盾，逐项照录未完成待办，不要包含已完成项。";
    output.request = question;
    const request = follow
      ? question
      : getRuntimeStrings("zh").dispatchPrompt("Codex", "codex", "汇总多篇笔记\n" + question);
    const job = engine.start({
      id,
      owner: a.key,
      origin: follow ? "continue" : "menu",
      parent: follow ? engine.list()[0] : undefined,
      paths: noteIds,
      request,
    });
    await Promise.race([
      done,
      new Promise((_, reject) => {
        timer = setTimeout(() => reject(Error("deadline")), 150000);
      }),
    ]);
    if (job.answer) output.answerSha256 = hashId(job.answer);
  } finally {
    clearTimeout(timer);
    engine.shutdown();
  }
}
(mode === "recover" || mode === "cancel-read" ? current() : run())
  .catch((e) => {
    output.error = e instanceof CodexError ? e.key : e.name;
  })
  .finally(() => {
    output.ended = new Date().toISOString();
    put();
  });
