import test from "node:test";
import assert from "node:assert/strict";
import { once } from "node:events";
import path from "node:path";
import { build } from "esbuild";

const result = await build({
  stdin: {     contents: [
      "pulseKernel", "eventServer", "graphLayout", "graphLinks", "localNotes",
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

test("R18 local extension exposes only authenticated POST /event and rejects browser requests", async t => {
  const events = [];
  const token = "synthetic-" + process.pid;
  const server = new m.ConstellationEventServer({
    getAuthToken: () => token, onEvent: event => events.push(event)
  });
  t.after(() => server.stop());
  assert.equal(server.isListening(), false);
  server.start(0);
  await once(server.server, "listening");
  assert.equal(server.server.address().address, "127.0.0.1");
  const host = "http://127.0.0.1:" + server.getBoundPort();
  for (const path of ["/health", "/stream", "/agents", "/telemetry", "/graph/context", "/event?token=test"]) {
    const res = await fetch(host + path);
    assert.equal(res.status, 404);
    assert.deepEqual(await res.json(), { ok: false });
  }
  const post = async (body, headers = {}, target = "/event") => {
    const response = await fetch(host + target, { method: "POST", headers: { "Content-Type":"application/json", ...headers }, body });
    assert.equal(response.headers.get("access-control-allow-origin"), null);
    return [response.status, await response.json()];
  };
  const a = JSON.stringify({actor:"Writer",action:"write",note:"Draft.md"});
  const b = JSON.stringify({bot_id:"审阅",state:"reviewing",target_path:"审阅.md"});
  const key = { Authorization: "Bearer " + token };
  assert.equal((await post(a))[0], 401);
  assert.equal((await post(a, { "X-Pulse-Token": "wrong" }))[0], 401);
  assert.equal((await post(a, { ...key, origin:"http://localhost:3000" }))[0], 403);
  assert.equal((await post(a, { ...key, origin:"https://invalid.example" }))[0], 403);
  assert.equal((await post(a, key, "/events/batch"))[0], 404);
  assert.equal((await post(a, key, "/agents/sync"))[0], 404);
  assert.equal((await post(a, { ...key, "Content-Type":"text/plain" }))[0], 415);
  assert.equal((await post(a + "\n{}", { ...key, "Content-Type":"application/x-ndjson" }))[0], 400);
  assert.equal((await post(" ".repeat(524289), key))[0], 413);
  assert.equal(events.length, 0);
  assert.deepEqual(await post(a, key), [200, { ok:true, accepted:1 }]);
  assert.deepEqual(await post(a + "\r\n" + b + "\n", { "Content-Type":"application/jsonl; charset=utf-8", "X-Pulse-Token": token }),
    [200, { ok:true, accepted:2 }]);
  assert.deepEqual(events.map(e=>[e.bot_id,e.state,e.target_path]), [
    ["Writer","writing","Draft.md"],["Writer","writing","Draft.md"],["审阅","reviewing","审阅.md"]
  ]);
  assert.ok(server.getLastPacketAt() > 0);
  server.stop();
  assert.equal(server.isListening(), false);
  assert.equal(server.getBoundPort(), 0);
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


import { r09LinksCases } from "./r09links.cases.mjs";
r09LinksCases(m);
