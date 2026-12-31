// Opt-in cancellation integration: bundle from the product entry points. Not part of normal npm tests.
import { existsSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { CodexTasks, actionId, isFinal } from "../../src/codexTasks";
import { CodexError } from "../../src/codexRuntime";

const [directory, output, permit] = process.argv.slice(2);
if (permit !== "allow-one-cancel" || existsSync(output) || !directory.endsWith("书展 R04"))
  throw Error("Missing isolated run scope");
const note = "地图指引.md",
  content = readFileSync(join(directory, note), "utf8");
if (content.length > 120 || !content.includes("[[周末书展]]")) throw Error("Expected the synthetic note");
const id = actionId();
const evidence = {
  id,
  scope: "Production task engine, non-UI cancellation integration only",
  started: new Date().toISOString(),
  approvals: 0,
  events: [],
};
writeFileSync(output, JSON.stringify(evidence), { flag: "wx" });
let done, task;
const complete = new Promise((resolve) => {
  done = resolve;
});
const engine = new CodexTasks({
  cwd: directory,
  readLocal: () => [],
  writeLocal: () => {},
  preferred: () => undefined,
  language: () => "zh",
  readNote: async (p) => {
    if (p !== note) throw Error();
    return content;
  },
  openExternal: () => {
    throw Error();
  },
  approve: (_, a) => {
    evidence.approvals++;
    a.resolve(false);
  },
  changed: (t) => {
    if (!t) return;
    evidence.events.push({
      at: new Date().toISOString(),
      state: t.state,
      method: t.timeline.at(-1).event,
      threadId: t.threadId,
      turnId: t.turnId,
      error: t.error,
    });
    if (t.state === "accepted") queueMicrotask(() => engine.cancel(t));
    if (isFinal(t.state) || t.state === "unknown") done();
  },
});
async function verify() {
  const user = await engine.check();
  evidence.plan = user.plan;
  evidence.allowed = user.allowed;
  evidence.runtime = engine.runtime?.version;
  task = engine.start({
    id,
    owner: user.key,
    origin: "menu",
    request: "请概括这篇虚构的配套记录。",
    paths: [note],
  });
  let timer;
  try {
    await Promise.race([
      complete,
      new Promise((_, reject) => {
        timer = setTimeout(() => reject(Error("timeout")), 120000);
      }),
    ]);
  } finally {
    clearTimeout(timer);
  }
  evidence.final = task.state;
  evidence.onlyOneInterrupt = task.timeline.filter((r) => r.event === "turn/interrupt").length === 1;
}
verify()
  .catch((e) => {
    evidence.error = e instanceof CodexError ? e.key : e.name;
  })
  .finally(() => {
    engine.shutdown();
    evidence.ended = new Date().toISOString();
    writeFileSync(output, JSON.stringify(evidence, null, 2));
  });
