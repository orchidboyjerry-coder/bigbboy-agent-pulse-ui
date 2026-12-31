import test from "node:test";
import assert from "node:assert/strict";
import { once } from "node:events";
import { mkdtempSync, rmSync, writeFileSync, appendFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { build } from "esbuild";
import path from "node:path";

// Real plugin server and Wasm, local-only callbacks. Every outbound submission
// uses the injected transport. The bundle has no live HTTPS implementation.
const out = await build({
  stdin: { contents: 'export * from "./src/grokBridge"; export * from "./src/eventServer";', resolveDir: process.cwd() },
  alias: { obsidian: path.resolve("tests/fixtures/obsidian-stub.js") },
  bundle: true, platform: "node", format: "esm", write: false,
  plugins: [{ name: "local-only", setup(b) {
    b.onResolve({ filter: /^(node:)?https$/ }, () => ({ path: "https", namespace: "local-only" }));
    b.onLoad({ filter: /.*/, namespace: "local-only" }, () => ({ contents: 'export function request(){throw Error("no outbound HTTPS in tests")}' }));
  } }]
});
const { GrokBridge, binding, ConstellationEventServer } =
  await import("data:text/javascript;base64," + Buffer.from(out.outputFiles[0].text).toString("base64"));
const bot = { id: "qa", name: "校核助手", aliases: ["QA-helper"] };
const cfg = { url: "https://api.x.ai/webhook/fixture-r12", key: "fixture-local-only" };
const notes = [{ path: "合成/码头.md", text: "本次实收十八件" }];
const instruction = "核对件数";

async function fixture(t, auth = "", deliver = async () => 200) {
  const secrets = new Map(), local = new Map(), settings = { agents: [bot] };
  const events = [], legacy = [], sends = [];
  const app = {
    secretStorage: { setSecret: (k, v) => secrets.set(k, v), getSecret: k => secrets.get(k) },
    saveLocalStorage: (k, v) => local.set(k, structuredClone(v)), loadLocalStorage: k => structuredClone(local.get(k)),
  };
  const host = { app, settings: () => settings, port: () => server.getBoundPort(), emit: e => events.push(e), changed() {} };
  const transport = async (target, raw, signal) => {
    sends.push({ target, raw, body: JSON.parse(raw), signal });
    return deliver(sends.at(-1));
  };
  let bridge = new GrokBridge(host, transport);
  const server = new ConstellationEventServer({
    getVersion: () => "fixture", getAgents: () => settings.agents, getAuthToken: () => auth,
    onReceipt: (token, body) => bridge.receive(token, body),
    acceptExternal: ev => !bridge.owns(ev.bot_id || ""),
    getDiagnostics: () => ({}), onSyncAgents: () => assert.fail("unexpected sync"), onEvent: e => legacy.push(e)
  });
  t.after(() => { bridge.close(); server.stop(); });
  server.start(0);
  await once(server.server, "listening");
  const address = server.server.address();
  assert.equal(address.address, "127.0.0.1");
  assert.equal(address.port, server.getBoundPort());
  const base = "http://127.0.0.1:" + address.port;
  await bridge.configure(bot.id, cfg);
  const send = (message = instruction, files = notes, confirm = cfg) => bridge.send(bot, files, message, confirm);
  const post = async (route, data, key = "") => {
    const response = await fetch(base + route, {
      method: "POST", redirect: "error", signal: AbortSignal.timeout(5000),
      headers: { "Content-Type": "application/json", ...(key ? { Authorization: key } : {}) },
      body: JSON.stringify(data)
    });
    return { status: response.status, body: await response.text() };
  };
  const receipt = async (packet, body, key = packet.callback.authorization) => {
    assert.equal(packet.callback.url, base + "/event");
    return (await post("/event", { task_id: packet.task_id, bot_id: packet.bot_id, ...body }, key)).status;
  };
  return { server, settings, local, events, legacy, sends, send, post, receipt, get bridge() { return bridge; },
    reload() { bridge.close(); bridge = new GrokBridge(host, transport); }
  };
}

test("R12 binding rejects off-site endpoints, plaintext, embedded credentials and invalid bearer fields", () => {
  assert.deepEqual(binding(cfg.url, "Authorization: Bearer " + cfg.key), cfg);
  assert.equal(binding("https://grok.com/hooks/example", cfg.key).key, cfg.key);
  for (const url of ["http://grok.com/hook", "https://grok.com.invalid/hook", "https://notx.ai/hook",
    "https://user@grok.com/hook", "https://x.ai:444/abc", "https://127.0.0.1/hook", "https://grok.com/", cfg.url + "#invalid"]) {
    assert.throws(() => binding(url, cfg.key));
  }
  for (const key of ["", "short", "a b c d e", "abcdefghi\nextra"]) assert.throws(() => binding(cfg.url, key));
});

for (const auth of ["", "legacy-only-token"]) {
  test("R12 real loopback task lifecycle, legacy authentication " + (auth ? "on" : "off"), async t => {
    const a = await fixture(t, auth);
    const row = await a.send();
    assert.equal(row.status, "submitted");
    assert.equal(row.http, 200);
    assert.equal(a.events.length, 0);
    assert.equal(a.server.getLastPacketAt(), 0);
    assert.equal(a.sends.length, 1);
    const { target, raw, body: packet } = a.sends[0];
    const key = packet.callback.authorization;
    assert.deepEqual(target, cfg);
    assert.equal(packet.schema, "bigbboy-pulse/1");
    assert.equal(packet.task_id, row.id);
    assert.equal(packet.bot_id, bot.id);
    assert.deepEqual(packet.notes, notes);
    assert.match(key, /^Bearer bbp12\.[\da-f-]{36}$/);
    assert.equal(Date.parse(packet.callback.expires_at), row.sent + 86400000);
    assert.equal(raw.includes(cfg.key), false);
    if (auth) assert.equal(raw.includes(auth), false);
    assert.equal(await a.receipt(packet, { seq: 1, phase: "start" }), 200);
    assert.equal(await a.receipt(packet, { seq: 2, phase: "progress", state: "reading",
      input_path: notes[0].path, tool_name: "notes", summary: "读取 " + key }), 200);
    assert.ok(a.server.getLastPacketAt() > 0);
    a.reload();
    assert.equal(a.bridge.rows[0].seq, 2);
    assert.equal(await a.receipt(packet, { seq: 3, phase: "waiting", retries: 1 }), 200);
    assert.equal(await a.receipt(packet, { seq: 4, phase: "progress", state: "reviewing" }), 200);
    assert.equal(await a.receipt(packet, { seq: 5, phase: "done", result: "已核验 18 件" }), 200);
    assert.equal(await a.receipt(packet, { seq: 6, phase: "error" }), 403);
    a.reload();
    const final = a.bridge.rows[0];
    assert.equal(final.status, "done");
    assert.equal(final.keyHash, "");
    assert.equal(final.result, "已核验 18 件");
    assert.equal(final.retries, 1);
    assert.deepEqual(a.events.map(e => e.state), ["thinking", "reading", "waiting", "reviewing", "idle"]);
    assert.equal(a.events[1].direction, "read");
    assert.equal(a.events[1].input_path, notes[0].path);
    assert.ok(a.events.every(e => e.bot_id === bot.id && e.task_id === row.id && !e.result));
    assert.deepEqual(a.legacy, []);
    assert.equal(a.sends.length, 1);
    const diskAndEvents = JSON.stringify([a.settings, [...a.local], a.events]);
    for (const value of [cfg.url, cfg.key, key.slice(7), notes[0].text, instruction]) {
      assert.equal(diskAndEvents.includes(value), false);
    }
  });
}

test("R12 task credentials cannot update a different task, bot, batch or agent registry", async t => {
  const a = await fixture(t);
  await a.send();
  await a.send("核对标题");
  const [x, y] = a.sends.map(s => s.body);
  const start = { phase: "start", seq: 1 };
  assert.notEqual(x.task_id, y.task_id);
  assert.notEqual(x.callback.authorization, y.callback.authorization);
  assert.equal(await a.receipt(x, start, y.callback.authorization), 403);
  assert.equal(await a.receipt(x, { ...start, bot_id: "other" }), 403);
  assert.equal(await a.receipt(x, { ...start, task_id: "unrelated" }), 403);
  assert.equal(await a.receipt(x, start, "Bearer bbp12.unissued"), 403);
  for (const route of ["/events/batch", "/agents/sync"]) {
    assert.equal((await a.post(route, [{ bot_id: "other" }], x.callback.authorization)).status, 403);
  }
  assert.equal(a.server.getLastPacketAt(), 0);
  assert.deepEqual(a.events, []);
  assert.deepEqual(a.legacy, []);
  a.bridge.rows[0].sent -= 86400001;
  assert.equal(await a.receipt(y, start), 403);
  await a.bridge.configure(bot.id, null);
  assert.equal(await a.receipt(x, start), 403);
  assert.equal(a.bridge.read(bot.id), null);
  assert.equal(a.bridge.rows[1].status, "detached");
});

test("R12 invalid, duplicate and out-of-order receipts cannot fake completion or write claims", async t => {
  const a = await fixture(t);
  const row = await a.send(), x = a.sends[0].body;
  for (const data of [{ seq: 0 }, { seq: 1.3 }, { seq: "1" }, { seq: 1, is_test: true },
    { seq: 1, phase: "invented" }, { seq: 1, phase: "done", result: " " }]) {
    assert.equal(await a.receipt(x, { phase: "start", ...data }), 400);
  }
  assert.equal(await a.receipt(x, { seq: 1, phase: "done", result: "a".repeat(100001) }), 413);
  assert.equal(a.events.length, 0);
  assert.equal(await a.receipt(x, { seq: 1, phase: "start" }), 200);
  assert.equal(await a.receipt(x, { seq: 3, phase: "progress", state: "writing",
    input_path: "not-supplied.md", output_path: "unverified.md" }), 200);
  assert.equal(await a.receipt(x, { seq: 3, phase: "done", result: "duplicate" }), 200);
  assert.equal(await a.receipt(x, { seq: 2, phase: "error" }), 200);
  assert.equal(a.events.length, 2);
  assert.equal(row.seq, 3);
  assert.equal(row.status, "progress");
  assert.equal(row.result, undefined);
  assert.equal(a.events[1].input_path, undefined);
  assert.equal(a.events[1].output_path, undefined);
  assert.notEqual(a.events[1].state, "writing");
  assert.equal(await a.receipt(x, { seq: 4, phase: "error", summary: "mock failure" }), 200);
  assert.equal(row.status, "failed");
  assert.equal(row.keyHash, "");
});

test("R12 legacy single, batch and JSONL sources cannot act for a bound bot by ID, display name or alias", async t => {
  const a = await fixture(t, "legacy-only");
  const auth = "Bearer legacy-only";
  const reserved = [bot.id, " QA ", bot.name, " qa-HELPER "].map(bot_id => ({ bot_id, phase: "start" }));
  const ordinary = { bot_id: "unbound", phase: "start" };
  for (const event of reserved) assert.equal((await a.post("/event", event, auth)).status, 403);
  const mixed = [...reserved, ordinary];
  assert.equal((await a.post("/event", ordinary)).status, 401);
  const batch = await a.post("/events/batch", { events: mixed }, auth);
  assert.equal(batch.status, 200);
  assert.equal(JSON.parse(batch.body).accepted, 1);
  assert.deepEqual(a.legacy, [ordinary]);
  const dir = mkdtempSync(path.join(tmpdir(), "bbp-r12-"));
  const file = path.join(dir, "events.jsonl");
  try {
    writeFileSync(file, "");
    a.server.configureJsonlTail(file);
    appendFileSync(file, mixed.map(e => JSON.stringify(e) + "\n").join(""));
    a.server.pollJsonlTail();
    assert.deepEqual(a.legacy.map(e => e.bot_id), ["unbound", "unbound"]);
    assert.deepEqual(a.events, []);
  } finally {
    a.server.configureJsonlTail("");
    rmSync(dir, { recursive: true, force: true });
  }
});

test("R12 no submission on stale preview, protected note, oversized UTF-8 or unavailable loopback", async t => {
  const a = await fixture(t);
  await assert.rejects(a.send(instruction, notes, { ...cfg, key: "fixture-obsolete" }), /binding/);
  await assert.rejects(a.send(instruction, []));
  await assert.rejects(a.send("   "));
  await assert.rejects(a.send("password=fictional-value"), /protected/);
  await assert.rejects(a.send(instruction, [{ path: "note.md", text: "api_key=fixture-only" }]), /protected/);
  await assert.rejects(a.send(instruction, [{ path: "note.md", text: "字".repeat(66000) }]), /size/);
  a.server.stop();
  await assert.rejects(a.send(), /binding/);
  assert.equal(a.sends.length, 0);
  assert.deepEqual(a.bridge.rows, []);
});

test("R12 a delayed fake HTTP acknowledgement cannot rewind real loopback progress or duplicate a pending request", async t => {
  let accept;
  const gate = new Promise(resolve => { accept = resolve; });
  const a = await fixture(t, "", () => gate);
  const delivery = a.send();
  await assert.rejects(a.send(), /pending/);
  assert.equal(a.sends.length, 1);
  assert.equal(await a.receipt(a.sends[0].body, { phase: "start", seq: 1 }), 200);
  accept(200);
  const row = await delivery;
  assert.equal(row.status, "started");
  assert.equal(row.http, 200);
  assert.equal(a.events.length, 1);
  assert.equal(a.sends.length, 1);
});

test("R12 rejected or ambiguous submission has no implied work and no retry, late uncertain receipts can recover", async t => {
  const statuses = [401, 408, 503];
  const a = await fixture(t, "", () => statuses.shift());
  const rejected = await a.send();
  assert.equal(rejected.status, "rejected");
  assert.equal(rejected.keyHash, "");
  assert.equal(await a.receipt(a.sends[0].body, { phase: "start", seq: 1 }), 403);
  const late = await a.send("第二份");
  assert.equal(late.status, "uncertain");
  assert.equal((await a.send("第三份")).status, "uncertain");
  assert.equal(a.sends.length, 3);
  assert.deepEqual(a.events, []);
  assert.equal(await a.receipt(a.sends[1].body, { phase: "progress", state: "reviewing", seq: 3 }), 200);
  assert.equal(late.status, "progress");
  assert.equal(a.events.length, 1);
  a.bridge.forget();
  assert.equal(a.bridge.rows.length, 2);
});

test("R12 unloading mid-submit aborts the transport, preserves uncertainty and accepts a verified late result", async t => {
  const a = await fixture(t, "", ({ signal }) => new Promise((_, reject) => {
    signal.addEventListener("abort", () => reject(Error("closed")), { once: true });
  }));
  const delivery = a.send();
  const [{ body, signal }] = a.sends;
  assert.equal(a.bridge.rows[0].status, "sending");
  a.reload();
  assert.equal(signal.aborted, true);
  await delivery;
  assert.equal(a.bridge.rows[0].status, "uncertain");
  assert.deepEqual(a.events, []);
  assert.equal(await a.receipt(body, { seq: 2, phase: "done", result: "迟到的确认" }), 200);
  assert.equal(a.bridge.rows[0].status, "done");
  assert.equal(a.bridge.rows[0].result, "迟到的确认");
  assert.equal(a.sends.length, 1);
});

test("R12 failed relink keeps previous credentials, task authority and results. Successful relink invalidates previous tasks",async t=>{
  const a=await fixture(t);
  const row=await a.send("one"), body=a.sends[0].body;
  const next={...cfg,key:"replacement-fixture"};
  await assert.rejects(a.bridge.configure(bot.id,next,async()=>{throw Error("fixture save failure")}));
  assert.deepEqual(a.bridge.read(bot.id),cfg);
  assert.equal(await a.receipt(body,{phase:"done",seq:1,result:"one"}),200);
  assert.equal(a.bridge.isVerified(row),true);
  const old=await a.send("two");
  await a.bridge.configure(bot.id,next,async()=>{});
  assert.equal(a.bridge.isVerified(row),false);
  assert.equal(old.status,"detached");
  assert.equal(await a.receipt(a.sends[1].body,{phase:"done",seq:1,result:"two"}),403);
});

test("R16 old clients do not touch newer storage APIs or transmit an unbound Grok task",async t=>{
  t.after(()=>{delete globalThis.__pulseTestApiVersion});
  for(const version of ["1.7.2","1.8.7","1.11.3"]){
    globalThis.__pulseTestApiVersion=version;
    let touches=0,changed=0;
    const app={
      get secretStorage(){touches++;throw Error("secret storage not available")},
      loadLocalStorage(){if(version==="1.7.2")touches++},
      saveLocalStorage(){if(version==="1.7.2")touches++},
    };
    const settings={grokProfiles:[{bot:bot.id,key:"old-binding"}]};
    const b=new GrokBridge({app,settings:()=>settings,changed:()=>changed++,port:()=>18923},()=>touches++);
    assert.equal(b.read(bot.id),null);
    await assert.rejects(b.configure(bot.id,cfg),/secret/);
    await assert.rejects(b.send(bot,notes,instruction,cfg),/binding/);
    b.forget();b.close();
    assert.equal(b.persistent,version!=="1.7.2");
    assert.equal(changed,1);
    assert.equal(touches,0);
    assert.deepEqual(settings.grokProfiles,[{bot:bot.id,key:"old-binding"}]);
  }
});
