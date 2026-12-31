import test from "node:test";
import assert from "node:assert/strict";
import { once } from "node:events";

export function r09HostCases(m) {
  function host(t, token = "") {
    const events = [], requests = [];
    const instance = new m.ConstellationEventServer({
      getVersion: () => "fixture", getAuthToken: () => token, getAgents: () => [],
      getDiagnostics: () => ({ jsonlPath: "private-diagnostics" }),
      onEvent: e => events.push(e), onSyncAgents: () => assert.fail("unexpected sync"),
    });
    const start = async (port = 0) => {
      instance.start(port);
      const server = instance.server;
      server.on("request", (req, res) => {
        const item = { path: req.url, auth: !!req.headers.authorization, data: "" };
        requests.push(item);
        req.on("data", part => { item.data += part; });
      });
      await once(server, "listening");
      return instance.getBoundPort();
    };
    t.after(() => instance.stop());
    return { instance, start, events, requests };
  }

  for (const auth of [false, true]) test("R09 self-check is isolated and correlated, auth " + auth, async t => {
    const a = host(t, auth ? "fixture-only" : "");
    const port = await a.start();
    await a.instance.checkLoopback(port, false);
    await a.instance.checkLoopback(port, true);
    await a.instance.checkLoopback(port, true);
    assert.deepEqual(a.requests.map(r => r.path), ["/health", "/health", "/event", "/health", "/event"]);
    assert.deepEqual(a.requests.map(r => r.auth), [false, false, auth, false, auth]);
    const [one, two] = a.requests.filter(r => r.path === "/event").map(r => JSON.parse(r.data));
    assert.deepEqual(Object.keys(one).sort(), ["instanceId", "probeId", "selfCheck"]);
    assert.equal(one.selfCheck, true);
    assert.notEqual(one.probeId, two.probeId);
    assert.equal(one.instanceId, two.instanceId);
    assert.equal(a.instance.getLastPacketAt(), 0);
    assert.deepEqual(a.events, []);
    // Auth and the normal ingress route still work after a diagnostic.
    const send = async body => fetch("http://127.0.0.1:" + port + "/event", {
      method: "POST", headers: auth ? { Authorization: "Bearer fixture-only" } : {}, body: JSON.stringify(body),
    });
    assert.equal((await send({ ...one, instanceId: "stale", bot_id: "bad" })).status, 400);
    assert.equal((await send({ bot_id: "agent" })).status, 200);
    assert.deepEqual(a.events, [{ bot_id: "agent" }]);
  });

  test("R09 host client checks server identity and rejects empty, wrong or stale metadata", async t => {
    const a = host(t);
    const port = await a.start();
    const json = await (await fetch("http://127.0.0.1:" + port + "/health", {
      headers: { "X-Pulse-Check": "1" },
    })).json();
    assert.equal(json.jsonlPath, undefined);
    const check = data => a.instance.checkLoopback(port, false, async () => ({ status: 200, json: data }));
    await check(json);
    for (const patch of [{ ok: false }, { port: port + 1 }, { version: "stale" }, { plugin: "other" }, { authEnabled: true }]) {
      await assert.rejects(check({ ...json, ...patch }));
    }
    await assert.rejects(check({}));
    await a.start(port);
    await assert.rejects(check(json));
    assert.equal(a.events.length, 0);
  });

  test("R09 conflicting Vault cannot transmit a token or a note, stale instance cannot pass", async t => {
    const a = host(t), b = host(t, "fixture-only");
    const port = await a.start();
    await assert.rejects(b.start(port), { code: "EADDRINUSE" });
    await assert.rejects(b.instance.checkLoopback(port, true));
    await assert.rejects(b.instance.checkLoopback(port, false));
    assert.equal(a.requests.length, 0);
    const id = a.instance.instanceId;
    a.instance.stop();
    await assert.rejects(a.instance.checkLoopback(port, true));
    await a.start(port);
    assert.notEqual(a.instance.instanceId, id);
    assert.deepEqual(a.events, []);
    assert.deepEqual(b.events, []);
  });

  for (const mode of ["empty", "other", "401", "500", "mismatch", "closed"]) {
    test("R09 no event or false positive on " + mode, async t => {
      const a = host(t, "fixture-only");
      const port = await a.start();
      const early = mode === "empty" || mode === "other";
      a.instance.server.prependListener("request", (req, res) => {
        if (req.url !== (early ? "/health" : "/event")) return;
        const end = res.end.bind(res);
        res.end = body => {
          const payload = JSON.parse(body);
          if (mode === "empty") return end("{}");
          if (mode === "closed") return res.destroy();
          if (mode === "other") payload.plugin = "other";
          if (mode === "mismatch") payload.probeId = "wrong";
          if (mode === "401" || mode === "500") res.statusCode = Number(mode);
          return end(JSON.stringify(payload));
        };
      });
      await assert.rejects(a.instance.checkLoopback(port, true));
      assert.equal(a.requests.length, early ? 1 : 2);
      assert.equal(a.instance.getLastPacketAt(), 0);
      assert.deepEqual(a.events, []);
    });
  }
}
