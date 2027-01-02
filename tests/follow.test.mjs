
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
      stdin: { contents: harness + "\nwindow.__h = mount(document);", resolveDir: fixtures, loader: "js" } ,
      bundle: true, loader: { ".png": "dataurl" }, write: false, format: "iife", platform: "browser",
      plugins: [{ name: "obsidian-stub", setup(b) { b.onResolve({ filter: /^obsidian$/ }, () => ({ path: path.join(fixtures, "obsidian-stub.js") })); } }],
    });
    fs.writeFileSync(path.join(dir, "bundle.js"), built.outputFiles[0].text);
    fs.writeFileSync(path.join(dir, "index.html"), "<!doctype html><html><body class='theme-dark'><script src='bundle.js'><\/script></body></html>");
    proc = spawn(chrome, ["--headless=new", "--disable-background-networking", "--no-first-run", "--no-default-browser-check", ...(process.platform === "linux" && process.getuid?.() === 0 ? ["--no-sandbox"] : []), "--remote-debugging-port=0", "--user-data-dir=" + profile, "--window-size=1200,800", "about:blank"], { stdio: "ignore", windowsHide: true });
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
    await fs.promises.rm(dir, { recursive: true, force: true, maxRetries: 12, retryDelay: 150 });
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
"  const pop = host.querySelector('.t1p-jelly-inspect-pop');",
"  const btn = pop && !pop.classList.contains('is-hidden') ? pop.querySelector('[data-v25=follow]') : null;",
"  if (!btn) return false;",
"  followOpened++;",
"  btn.click();",
"  return true;",
"};",
"let followOpened = 0;",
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
"  samples.push({ t: performance.now() - t0, panX: renderer.panX, panY: renderer.panY, bx: b ? b.x : null, by: b ? b.y : null, locked: ov.isEyeballFollowLocked(), anchor: ov.patrolInspectAnchor, hold: ov.nodeFloat.galaxy.hold, nx: renderer.nodes[0].x, ny: renderer.nodes[0].y });",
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
"host.dispatchEvent(new WheelEvent('wheel', {bubbles:true,deltaY:-22}));",
"const lockedThird = ov.isEyeballFollowLocked();",
"host.setAttribute('tabindex','-1');host.focus();",
"host.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true, cancelable:true }));",
"const lockedAfterEsc = ov.isEyeballFollowLocked();",
"await sleep(200);",
 "host.dispatchEvent(new KeyboardEvent('keydown', { key:' ',code:'Space',bubbles:true,cancelable:true }));",
"await sleep(310);host.dispatchEvent(new KeyboardEvent('keyup',{key:' ',code:'Space',bubbles:true}));",
"window.dispatchEvent(new Event('resize'));",
"const lockedFourth = ov.isEyeballFollowLocked();",
"const rr = host.getBoundingClientRect();",
"const po = { bubbles: true, cancelable: true, clientX: rr.left + 60, clientY: rr.top + 700, button: 0 };",
"host.dispatchEvent(new PointerEvent('pointerdown', po));",
"window.dispatchEvent(new PointerEvent('pointermove', Object.assign({}, po, { clientX: po.clientX + 30 })));",
"window.dispatchEvent(new PointerEvent('pointerup', po));",
"const lockedAfterDrag = ov.isEyeballFollowLocked();",
"const inspections = ov.patrolInspectLog.map(x => ({ anchor: x.anchor, n: x.nodes.length, results: x.results }));",
"const ambient = ov.ambientHealth ? ov.ambientHealth.issues.length : -1;",
"return { followOpened, inspections, ambient, botsPatrolling, busy, early, late, dbg, visibleBefore, patrolHold, lockedAfterClick, samples, lockedAfterWheel, lockedAgain, lockedAfterReclick, lockedThird, lockedAfterEsc, lockedFourth, lockedAfterDrag };",
].join("\n");

test("52. Idle eyeball follow keeps the eyeball centered while eyeball, patrol and galaxy keep moving; only the explicit unlock action or focused Escape releases it", { skip: chrome ? false : "Chrome not installed", timeout: 90000 }, async () => {
  const r = await withPage((evaluate) => evaluate("(async()=>{" + scenario + "\n})()"));
  console.log("DBG", r.dbg, r.early, r.late, "busy", r.busy);
  assert.ok(r.visibleBefore, "eyeball visible in idle");
  assert.ok(r.patrolHold, "idle patrol active");
  assert.equal(r.followOpened, 3, "eyeball click opens the inspection overlay with its follow button");
  assert.equal(r.lockedAfterClick, true, "follow button locks follow");
  const s = r.samples;
  assert.ok(s.every((x) => x.locked), "follow stays locked during 12s");
  const tail = s.filter((x) => x.t >= 4000);
  // Section 21: follow lock only makes the camera track the eyeball. The eyeball keeps patrolling
  // (advancing to new stops) and the galaxy keeps orbiting; the camera follows the eyeball.
  const anchors = new Set(tail.map((x) => x.anchor).filter(Boolean));
  assert.ok(anchors.size >= 2, "patrol advances to new stops while follow is locked: " + [...anchors].join(","));
  assert.ok(tail.every((x) => x.hold === false), "galaxy is not held while follow is locked");
  let nodeTravel = 0;
  for (let i = 1; i < tail.length; i++) nodeTravel += Math.hypot(tail[i].nx - tail[i - 1].nx, tail[i].ny - tail[i - 1].ny);
  assert.ok(nodeTravel > 20, "galaxy keeps moving while follow is locked: " + nodeTravel.toFixed(1));
  const centered = tail.filter((x) => x.bx != null && Math.hypot(x.bx - 468, x.by - 400) < 170).length;
  assert.ok(centered / tail.length >= 0.6, "eyeball stays near the viewport center in " + centered + "/" + tail.length + " samples");
  // Camera follows the eyeball's actual movement: compare camera pan delta with the eyeball's
  // graph-space delta (screen delta + pan delta) over ~0.5s windows.
  let agree = 0, windows = 0;
  for (let i = 5; i < tail.length; i++) {
    const p0 = tail[i - 5], p1 = tail[i];
    if (p0.bx == null || p1.bx == null) continue;
    const camX = p1.panX - p0.panX, camY = p1.panY - p0.panY;
    const eyeX = (p1.bx - p0.bx) + camX, eyeY = (p1.by - p0.by) + camY;
    const cam = Math.hypot(camX, camY), eye = Math.hypot(eyeX, eyeY);
    if (eye < 8) continue;
    windows++;
    if ((camX * eyeX + camY * eyeY) / (cam * eye || 1) > 0.3) agree++;
  }
  assert.ok(windows >= 3, "eyeball moved while locked (" + windows + " windows)");
  assert.ok(agree / windows >= 0.6, "camera follows the eyeball movement: " + agree + "/" + windows);
  // No runaway: pan stays bounded by the graph extent the eyeball visits.
  const span = Math.max(...tail.map((x) => x.panX)) - Math.min(...tail.map((x) => x.panX)) + Math.max(...tail.map((x) => x.panY)) - Math.min(...tail.map((x) => x.panY));
  let maxStep = 0;
  for (let i = 1; i < tail.length; i++) maxStep = Math.max(maxStep, Math.hypot(tail[i].panX - tail[i - 1].panX, tail[i].panY - tail[i - 1].panY));
  console.log(JSON.stringify({ anchors: [...anchors], nodeTravel: +nodeTravel.toFixed(1), centered, n: tail.length, windows, agree, span: +span.toFixed(1), maxStep: +maxStep.toFixed(1) }));
  assert.ok(span < 4000, "camera pan unbounded: span " + span);
  assert.ok(maxStep < 250, "camera jump too large: " + maxStep);
  assert.equal(r.lockedAfterWheel, true, "zoom preserves follow");
  assert.equal(r.lockedAgain, false, "explicit click unlocks after zoom");
  assert.equal(r.lockedAfterReclick, true, "explicit click locks again");
  assert.equal(r.lockedThird, true);
  assert.equal(r.lockedAfterEsc, false, "Escape in the focused graph unlocks follow");
  assert.equal(r.lockedFourth, true);
  assert.equal(r.lockedAfterDrag, true, "drag/pan preserves follow");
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

test("R17 camera holds a moving demo through delayed 2x projection, no visible files, panel scroll and freeze", { skip: chrome ? false : "Chrome not installed", timeout: 45000 }, async () => {
  const r = await withPage(evaluate => evaluate(`(() => {
    const {ov,manager,host,state,files,settings} = window.__h;
    const native = ov.leaf.view.renderer;
    const cv = ov.nativeGraphCanvas();
    host.style.position="relative"; cv.style.cssText="position:absolute; left:0; top:0; width:1200px; height:800px";
    cv.width = 2400; cv.height = 1600;
    native.scale = 2;
    native.panX = native.panY = 0;
    let panX = 0, panY = 0, now = performance.now() + 100;
    native.hanger = { scale: { x: 2 }, toGlobal: p => ({ x: 2*p.x+panX, y: 2*p.y+panY }) };
    const motion = ov.nodeFloat.step;
    ov.nodeFloat.step = () => false;
    ov.nodeFloat.galaxy.zones = () => null;
    state.test = true;
    settings.enableIdlePatrol = false;
    let frame = 0;
    const tick = () => {
      // Simulate a one-frame PIXI delay and orbiting stars moving together.
      const x = native.panX, y = native.panY;
      native.nodes.forEach((n,i) => {
        n.x = 115 + 104*(i%4) + 31*Math.sin(frame/12);
        n.y = 370 + 103*Math.floor(i/4) + 29*Math.cos(frame/14);
      });
      ov.renderFrame(now);
      panX = x; panY = y; now += 1000/60; frame++;
    };
    tick(); ov.demoHarvest(4); tick(); ov.toggleEyeballFollow();
    const cx = 600; // No incoming actor means no reserved sidebar.
    const targets = () => [...ov.demoEyes].sort().join(",");
    const initial = targets();
    let maxError = 0, maxStep = 0, missing = 0;
    for(let i=0;i<340;i++){
      const x = native.panX, y = native.panY;
      tick();
      maxStep = Math.max(maxStep,Math.hypot(native.panX-x,native.panY-y)/2);
      if(i<145) continue;
      const eye = ov.codexJellyfish.getBrainScreenPoint();
      if(!eye){missing++;continue}
      maxError = Math.max(maxError,Math.hypot(eye.x-cx,eye.y-400));
    }
    const stable = targets() === initial && ov.demoEyes.size === 4;
    // A lock must follow the free centre after the user moves the dock,
    // without a one-frame jump, losing the batch or leaving follow mode.
    const dockCentre = [];
    for (const [side, layout] of [["left", "full"], ["right", "mini"], ["right", "full"]]) {
      settings.dockSide = side;
      ov.dock.setDockMode(layout, false);
      let stepMax = 0;
      for (let j=0;j<95;j++){
        const x = native.panX, y = native.panY;
        tick();
        stepMax = Math.max(stepMax,Math.hypot(native.panX-x,native.panY-y)/2);
      }
      const expected=600; // A hidden sidebar reserves no space in any layout.
      const e = ov.codexJellyfish.getBrainScreenPoint();
      dockCentre.push([side,layout,Math.hypot(e.x-expected,e.y-400),stepMax,ov.isEyeballFollowLocked()]);
    }
    const refusedFit = !ov.fitGraphToViewport(false);
    manager.frozen=true;
    const before = [native.panX,native.panY];
    for(let i=0;i<18;i++)tick();
    const frozen = native.panX === before[0] && native.panY === before[1];
    manager.frozen=false;
    const pop=host.createDiv({cls:"t1p-popover"});
    pop.dispatchEvent(new WheelEvent("wheel",{bubbles:true,deltaY:30}));
    const locked = ov.isEyeballFollowLocked();
    // With a close-up of empty sky the nearest five files in this leaf
    // must stay eligible for the scheduled round; untracked Bots stay local.
    for(const pt of ov.lastCoords.values()) pt.x+=2000;
    const bots = ov.pickRandomVisibleNodes(5,false).length;
    ov.demoHarvest(5);
    const batch = [...ov.demoEyes];
    const resumed = batch.every(id=>files.some(f=>f.path===id)) && targets()!==initial;
    tick();
    const alive = !!ov.codexJellyfish.getBrainScreenPoint();
    host.dispatchEvent(new WheelEvent("wheel",{bubbles:true,deltaY:30}));
    const kept = ov.isEyeballFollowLocked();
    const noRefit = !ov.fitGraphToViewport(false);
    ov.toggleEyeballFollow();
    settings.followBotId = "A01";
    tick();
    const cb = ov.dock.cb;
    const selected = cb.isFollowingBot("A01");
    ov.toggleEyeballFollow();
    const paused = !cb.isFollowingBot("A01");
    cb.onToggleFollowBot("A01");
    const stillLocked = ov.isEyeballFollowLocked();
    ov.toggleEyeballFollow();
    cb.onToggleFollowBot("A01");
    const restored = stillLocked && cb.isFollowingBot("A01") && !ov.isEyeballFollowLocked();
    ov.nodeFloat.step = motion;
    return {dockCentre,botToggle:selected&&paused&&restored,maxError,maxStep,missing,stable,refusedFit,frozen,locked,bots,resumed,count:batch.length,alive,kept,noRefit};
  })()`));
  console.log("R17 demo camera",r);
  assert.ok(r.maxError < 18 && r.maxStep <= 11.01 && r.missing === 0);
  assert.ok(r.dockCentre.every(([, ,error,step,locked])=>locked && error<18 && step<=11.01),
    "follow centre did not adapt to a change in dock side or size: "+JSON.stringify(r.dockCentre));
  assert.ok(r.stable && r.refusedFit && r.frozen && r.locked && r.kept && r.noRefit);
  assert.ok(r.alive && r.resumed && r.count === 5 && r.bots === 0 && r.botToggle);
});
