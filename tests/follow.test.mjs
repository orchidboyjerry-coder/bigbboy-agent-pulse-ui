
import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { spawn } from "node:child_process";
import { fileURLToPath, pathToFileURL } from "node:url";
import esbuild from "esbuild";

const here = path.dirname(fileURLToPath(import.meta.url));
const root = path.resolve(here, "..");
const fixtures = path.join(here, "fixtures");
const chrome = [process.env.CHROME_PATH, "/usr/bin/google-chrome", "/usr/bin/google-chrome-stable", "/usr/bin/chromium"].find((p) => p && fs.existsSync(p));

async function withPage(fn) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "pulse-follow-"));
  const profile = path.join(dir, "profile");
  let proc;
  try {
    const harness = fs.readFileSync(path.join(fixtures, "dom-harness.js"), "utf8");
    const built = await esbuild.build({
      stdin: { contents: harness + "\nwindow.__h = mount(document);", resolveDir: fixtures, loader: "js" },
      bundle: true, write: false, format: "iife", platform: "browser",
      plugins: [{ name: "obsidian-stub", setup(b) { b.onResolve({ filter: /^obsidian$/ }, () => ({ path: path.join(fixtures, "obsidian-stub.js") })); } }],
    });
    fs.writeFileSync(path.join(dir, "bundle.js"), built.outputFiles[0].text);
    fs.writeFileSync(path.join(dir, "index.html"), "<!doctype html><html><body class='theme-dark'><script src='bundle.js'><\/script></body></html>");
    proc = spawn(chrome, ["--headless=new", "--no-sandbox", "--disable-gpu", "--remote-debugging-port=0", "--user-data-dir=" + profile, "--window-size=1200,800", "about:blank"], { stdio: "ignore" });
    const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
    const portFile = path.join(profile, "DevToolsActivePort");
    let port = "";
    for (let i = 0; i < 100 && !port; i++) {
      if (fs.existsSync(portFile)) port = fs.readFileSync(portFile, "utf8").split("\n")[0];
      if (!port) await sleep(100);
    }
    assert.ok(port, "headless Chrome did not start");
    const pages = await (await fetch("http://127.0.0.1:" + port + "/json")).json();
    const ws = new WebSocket(pages.find((p) => p.type === "page").webSocketDebuggerUrl);
    await new Promise((r, j) => { ws.onopen = r; ws.onerror = j; });
    let id = 0; const pending = new Map();
    ws.onmessage = (m) => { const d = JSON.parse(m.data); if (pending.has(d.id)) { pending.get(d.id)(d); pending.delete(d.id); } };
    const send = (method, params = {}) => new Promise((r) => { const i = ++id; pending.set(i, r); ws.send(JSON.stringify({ id: i, method, params })); });
    const evaluate = async (expression) => {
      const out = await send("Runtime.evaluate", { expression, awaitPromise: true, returnByValue: true });
      if (out.result.exceptionDetails) throw new Error(out.result.exceptionDetails.exception?.description || out.result.exceptionDetails.text);
      return out.result.result.value;
    };
    await send("Page.navigate", { url: pathToFileURL(path.join(dir, "index.html")).href });
    for (let i = 0; i < 100; i++) { if (await evaluate("!!window.__h").catch(() => false)) break; await sleep(100); }
    try { return await fn(evaluate); } finally { ws.close(); }
  } finally {
    if (proc) { const exited = new Promise((r) => proc.once("exit", r)); proc.kill(); await exited; }
    fs.rmSync(dir, { recursive: true, force: true, maxRetries: 5 });
  }
}

const scenario = [
"const h = window.__h, ov = h.ov, host = h.host;",
"const renderer = ov.leaf.view.renderer;",
"const sleep = (ms) => new Promise((r) => setTimeout(r, ms));",
"const jelly = ov.codexJellyfish;",
"const clickEye = () => {",
"  const p = jelly.getBrainScreenPoint();",
"  if (!p) return false;",
"  const r = host.getBoundingClientRect();",
"  const o = { bubbles: true, cancelable: true, clientX: r.left + p.x, clientY: r.top + p.y, button: 0 };",
"  host.dispatchEvent(new PointerEvent('pointerdown', o));",
"  window.dispatchEvent(new PointerEvent('pointerup', o));",
"  host.dispatchEvent(new MouseEvent('click', o));",
"  return true;",
"};",
"const early = [ov.lastNativeNodeCount, ov.lastCoordTier, ov.rafId, ov.idleQuietSinceMs, document.visibilityState, ov.destroyed].join('|');",
"for (let i = 0; i < 60 && !(jelly.isIdlePatrolHolding() && jelly.getBrainScreenPoint()); i++) await sleep(500);",
"await sleep(1500);",
"const busy = [h.manager.getRealSessions().size, jelly.getActiveNodeIds().length, h.manager.isTestLoopRunning(), h.manager.isReplaying(), h.settings.enableIdlePatrol, JSON.stringify([...h.manager.getRealSessions().values()].map(s=>[s.botId,s.state,s.isTest,s.expiresAt-Date.now()]))].join('|');",
"const late = [ov.lastNativeNodeCount, ov.lastCoordTier, ov.rafId, ov.idleQuietSinceMs, ov.patrolActive, performance.now()].join('|');",
"const dbg = [jelly.active, jelly.currentAlpha, jelly.initializedPos, jelly.idlePatrolHold, host.querySelectorAll('canvas').length, renderer.nodes.length, document.querySelectorAll('canvas').length].join('|');",
"const visibleBefore = !!jelly.getBrainScreenPoint();",
"const patrolHold = jelly.isIdlePatrolHolding();",
"const botsPatrolling = ov.patrolBots.size + ov.patrolTargets.size;",
"clickEye();",
"const lockedAfterClick = ov.isEyeballFollowLocked();",
"const samples = [];",
"const t0 = performance.now();",
"while (performance.now() - t0 < 16000) {",
"  const b = jelly.getBrainScreenPoint();",
"  samples.push({ t: performance.now() - t0, panX: renderer.panX, panY: renderer.panY, bx: b ? b.x : null, by: b ? b.y : null, locked: ov.isEyeballFollowLocked() });",
"  await sleep(100);",
"}",
"host.dispatchEvent(new WheelEvent('wheel', { bubbles: true, deltaY: 40 }));",
"const lockedAfterWheel = ov.isEyeballFollowLocked();",
"await sleep(300);",
"clickEye();",
"const lockedAgain = ov.isEyeballFollowLocked();",
"await sleep(300);",
"clickEye();",
"const lockedAfterReclick = ov.isEyeballFollowLocked();",
"await sleep(300);",
"clickEye();",
"const lockedThird = ov.isEyeballFollowLocked();",
"window.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }));",
"const lockedAfterEsc = ov.isEyeballFollowLocked();",
"await sleep(200);",
"clickEye();",
"const lockedFourth = ov.isEyeballFollowLocked();",
"const rr = host.getBoundingClientRect();",
"const po = { bubbles: true, cancelable: true, clientX: rr.left + 60, clientY: rr.top + 700, button: 0 };",
"host.dispatchEvent(new PointerEvent('pointerdown', po));",
"window.dispatchEvent(new PointerEvent('pointermove', Object.assign({}, po, { clientX: po.clientX + 30 })));",
"window.dispatchEvent(new PointerEvent('pointerup', po));",
"const lockedAfterDrag = ov.isEyeballFollowLocked();",
"const inspections = ov.patrolInspectLog.map(x => ({ anchor: x.anchor, n: x.nodes.length, results: x.results }));",
"const ambient = ov.ambientHealth ? ov.ambientHealth.issues.length : -1;",
"return { inspections, ambient, botsPatrolling, busy, early, late, dbg, visibleBefore, patrolHold, lockedAfterClick, samples, lockedAfterWheel, lockedAgain, lockedAfterReclick, lockedThird, lockedAfterEsc, lockedFourth, lockedAfterDrag };",
].join("\n");

test("52. Idle eyeball follow converges and never drifts; wheel/Escape/re-click/drag release it", { skip: chrome ? false : "Chrome not installed", timeout: 90000 }, async () => {
  const r = await withPage((evaluate) => evaluate("(async()=>{" + scenario + "\n})()"));
  console.log("DBG", r.dbg, r.early, r.late, "busy", r.busy);
  assert.ok(r.visibleBefore, "eyeball visible in idle");
  assert.ok(r.patrolHold, "idle patrol active");
  assert.equal(r.lockedAfterClick, true, "click locks follow");
  const s = r.samples;
  assert.ok(s.every((x) => x.locked), "follow stays locked during 12s");
  const tail = s.filter((x) => x.t >= 4000);
  let moving = 0, total = 0, maxStep = 0;
  for (let i = 1; i < tail.length; i++) {
    const d = Math.hypot(tail[i].panX - tail[i - 1].panX, tail[i].panY - tail[i - 1].panY);
    total += d; if (d > 0.5) moving++; maxStep = Math.max(maxStep, d);
  }
  const span = Math.max(...tail.map((x) => x.panX)) - Math.min(...tail.map((x) => x.panX)) + Math.max(...tail.map((x) => x.panY)) - Math.min(...tail.map((x) => x.panY));
  console.log(JSON.stringify({ moving, n: tail.length, total: +total.toFixed(2), maxStep: +maxStep.toFixed(2), span: +span.toFixed(2), first: s[0], at4: tail[0], last: s[s.length - 1] }));
  assert.ok(moving / (tail.length - 1) < 0.35, "camera keeps moving (drift) in " + moving + "/" + (tail.length - 1) + " samples");
  assert.ok(span < 900, "camera pan unbounded: span " + span);
  const last = s[s.length - 1];
  assert.ok(last.bx != null && Math.hypot(last.bx - 468, last.by - 400) < 140, "eyeball not centered: " + last.bx + "," + last.by);
  assert.equal(r.lockedAfterWheel, false, "wheel releases follow");
  assert.equal(r.lockedAgain, true);
  assert.equal(r.lockedAfterReclick, false, "re-click releases follow");
  assert.equal(r.lockedThird, true);
  assert.equal(r.lockedAfterEsc, false, "Escape releases follow");
  assert.equal(r.lockedFourth, true);
  assert.equal(r.lockedAfterDrag, false, "drag/pan releases follow");
  console.log("INSP", JSON.stringify(r.inspections), "ambient", r.ambient, "bots", r.botsPatrolling);
  assert.equal(r.botsPatrolling, 0, "idle bots must not patrol");
  assert.ok(r.inspections.length >= 1, "eyeball performed real health inspection");
  for (const it of r.inspections) {
    assert.ok(it.n >= 1 && it.n <= 5, "1-5 nodes per stop");
    assert.equal(Object.keys(it.results).length, it.n);
  }
  assert.ok(r.inspections.some((it) => it.n >= 3), "a stop inspected 3-5 concurrent nodes");
  assert.ok(r.ambient >= 0, "health cache populated");
});
