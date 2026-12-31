import { r09HostCases } from "./r09host.cases.mjs";
import test from "node:test";
import assert from "node:assert/strict";
import { once } from "node:events";
import { mkdtempSync, appendFileSync, rmSync, writeFileSync } from "node:fs";
import os from "node:os";
import path from "node:path";
import { build } from "esbuild";

const result = await build({
  stdin: {     contents: [
      "pulseKernel", "eventServer", "graphLayout", "graphLinks", "codexEvidence", "localNotes",
      "i18n", "v24I18n", "interactionI18n", "codexI18n"
    ].map(k => 'export * from "./src/' + k + '";').join("\n"), resolveDir: process.cwd()   },
  bundle: true, write: false, format: "esm", platform: "node",
  alias: { obsidian: path.resolve("tests/fixtures/obsidian-stub.js") },
});
const m = await import("data:text/javascript;base64," + Buffer.from(result.outputFiles[0].text).toString("base64"));

test("R07 kernel coalesces startup, discards unloaded compilations and renews all scratch views", async () => {
  const pending = m.loadKernel();
  assert.equal(pending, m.loadKernel());
  m.releaseKernel();
  assert.equal(await pending, false);
  assert.equal(await m.loadKernel(), true);
  const a = m.kernel();
  assert.equal(m.plan("abi", null), 7);
  const v = m.floats(4);
  v.set([12, 34, 56, 78]);
  m.words(160000);
  m.putText("🧪汉字".repeat(65000));
  assert.deepEqual([...m.floats(4).slice(0, 4)], [12, 34, 56, 78]);
  m.eraseText(260000);
  assert(m.textBuffer(260000).subarray(0, 260000).every(n => n === 0));
  assert.equal(m.kernel(), a);
  m.releaseKernel();
  assert.equal(await m.loadKernel(), true);
  assert.notEqual(m.kernel(), a);
  assert.equal(m.floats(1)[0], 0);
});

test("R07 resolved locale and legacy fallbacks preserve all eight resource columns", () => {
  const labels = new Set();
  for (const lang of ["zh", "en", "ja", "ko", "de", "fr", "es", "pt"]) {
    assert.equal(m.resolveLang(lang), lang);
    assert.equal(m.resolveV24Lang("auto", lang.toUpperCase() + "-XY"), lang);
    labels.add(m.cx(lang, "kernelError"));
    assert(m.ix(lang, "modeStatus", 123).includes("123"));
  }
  assert.equal(labels.size, 8);
  assert.equal(m.resolveV24Lang("auto", "xx"), "zh");
  assert.equal(m.chooseLanguage("auto", "xx"), "en");
});

test("R07 graph model is leaf-local and does not leak overrides on node object replacement", () => {
  const old = () => 13;
  const one = { id: "父.md", x: 0, y: 0, getSize: old };
  const nodes = [one, { id: "🪐.md", x: 15, y: 22 }];
  const r = { nodes, links: [{ source: one.id, target: nodes[1].id }], nodeScale: 1 };
  const other = { nodes: [{ id: "B.md", x: 100, y: 0 }], links: [], nodeScale: 1 };
  const a = new m.GalaxyMotion(), b = new m.GalaxyMotion();
  a.enabled = b.enabled = true;
  a.advance(r, 1, false); a.advance(r, 1500, false); b.advance(other, 1, false);
  assert.equal(a.zones().owner.has("B.md"), false);
  assert.equal(b.zones(), null);
  assert.notEqual(one.getSize, old);
  nodes[0] = { id: "父.md", x: 0, y: 0, getSize: old };
  a.advance(r, 1600, false);
  assert.equal(one.getSize, old);
  assert.notEqual(nodes[0].getSize, old);
  const later = () => 38;
  nodes[0].getSize = later;
  a.reset(); b.reset();
  assert.equal(nodes[0].getSize, later);
  assert.equal(typeof other.nodes[0].getSize, "undefined");
});

test("R07 UTF-16 evidence references survive buffer growth and exclude ambiguous citations", () => {
  const answer = "🧪".repeat(48000) + "【S2:L45｜有效 引文】 【S1】 【S3:0|x】";
  const refs = m.citations(answer);
  assert.deepEqual(refs[0], { token: "【S2:L45｜有效 引文】", index: 1, line: 45, quote: "有效 引文" });
  assert.equal(refs.length, 3);
  assert.equal(m.citations("【S23:5|甲乙丙】".repeat(200)).length, 128);
  assert.deepEqual(m.citations("【S12345】 【S0:1|】"), []);
  const selection = "🪐原始选段";
  const source = selection + "\r\n" + selection;
  assert.equal(m.locateSelection(source, m.sourceStamp("A", "id", selection, { from: 0 })), undefined);
});

test("R07 event server preserves local auth, accepts only valid events and removes private fields from SSE", async t => {
  const events = [];
  const marker = "synthetic-" + process.pid;
  const server = new m.ConstellationEventServer({
    getAuthToken: () => marker, getAgents: () => [], getVersion: () => "fixture", getDiagnostics: () => ({}),
    onEvent: e => events.push(e), onSyncAgents: () => { },
  });
  const dir = mkdtempSync(path.join(os.tmpdir(), "pulse-events-"));
  t.after(() => { server.stop(); rmSync(dir, { recursive: true, force: true }); });
  server.start(0);
  await once(server.server, "listening");
  const host = "http://127.0.0.1:" + server.server.address().port;
  const get = (url, params) => fetch(host + url, params);
  const health = await get("/health", { headers: { origin: "http://localhost.invalid" } });
  assert.equal(health.headers.get("access-control-allow-origin"), null);
  assert.equal((await health.json()).authEnabled, true);
  const local = await get("/agents", { headers: { origin: "app://obsidian.md" } });
  assert.equal(local.headers.get("access-control-allow-origin"), "app://obsidian.md");
  await local.text();
  const unauthorized = await get("/telemetry");
  assert.equal(unauthorized.status, 401);
  await unauthorized.text();
  const submit = await get("/events/batch", {    method: "POST", headers: { "X-Pulse-Token": marker },
    body: JSON.stringify([{ bot_id: "Test-1", avatar: "file:///no" }, null, {}, { bot_id: "Test-2" }])  });
  assert.deepEqual(await submit.json(), { ok: true, accepted: 2 });
  assert.equal(events[0].avatar, "");
  const abort = new AbortController();
  const stream = await get("/stream", { headers: { "X-Pulse-Token": marker }, signal: abort.signal });
  const reader = stream.body.getReader();
  await reader.read();
  server.broadcastStreamEvent({ type: "bot_event", bot_id: "Test-1", state: "reading", target_path: "Fixture.md", ts: 100, raw: "not public" });
  const item = new TextDecoder().decode((await reader.read()).value);
  assert.deepEqual(JSON.parse(item.slice(6)), { type: "bot_event", bot_id: "Test-1", state: "reading", target_path: "Fixture.md", ts: 100 });
  abort.abort();
  const file = path.join(dir, "events.jsonl");
  writeFileSync(file, '{"bot_id":"old"}\n');
  server.configureJsonlTail(file);
  const packet = Buffer.from('{"bot_id":"中文🛰️"}\r\n');
  appendFileSync(file, packet.subarray(0, 13));
  server.pollJsonlTail();
  assert.equal(events.length, 2);
  appendFileSync(file, packet.subarray(13));
  server.pollJsonlTail();
  assert.equal(events[2].bot_id, "中文🛰️");
  server.stop();
  assert.equal(server.isListening(), false);
  assert.equal(server.getJsonlStatus().enabled, false);
  assert.equal(server.sseClients.size, 0);
});

test("R08 buffer ownership across growth, compaction, unload and a rejected initialization",async()=>{
  m.releaseKernel();
  const compile=WebAssembly.compile;
  try{
    WebAssembly.compile=async()=>{throw new Error("injected compile error")};
    await assert.rejects(m.loadKernel(),/injected compile error/);
  }finally{WebAssembly.compile=compile;m.releaseKernel()}
  assert.equal(await m.loadKernel(),true);
  const k=m.kernel();
  m.words(5).set([8,7,6,5,4]);
  k.memory.grow(1);
  assert.deepEqual([...m.words(5).slice(0,5)],[8,7,6,5,4]);
  const left="前"+"a".repeat(260000)+"📦", right="🖊️右";
  const [a,b]=m.compareLines(left,right);
  assert.equal(a[0].text,left);assert.equal(b[0].text,right);
  assert.equal(m.textPrefix("q".repeat(95)+"📦a",96,true),"q".repeat(95));
  assert.equal(m.textPrefix("z".repeat(95)+"e\u0301",96,true),"z".repeat(95));
  assert.equal(m.textPrefix("A📦",2),"A");
  for(const size of [2047,2048,2049,7000,1]){
    const text="甲\n".repeat(size);
    const [before,after]=m.compareLines(text,"甲\n乙\n");
    assert.equal(before.length,size);assert.equal(after[0].shared,true);
    assert.equal(m.plan("abi",null),7);
  }
  m.releaseKernel();assert.equal(await m.loadKernel(),true);assert.notEqual(k,m.kernel());
});

r09HostCases(m);

import { r09LinksCases } from "./r09links.cases.mjs";
r09LinksCases(m);
