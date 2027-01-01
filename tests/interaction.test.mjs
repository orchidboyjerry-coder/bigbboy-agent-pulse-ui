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
const LANGS = ["zh", "en", "ja", "ko", "de", "fr", "es", "pt"];

function findChrome() {
  const candidates = [process.env.CHROME_PATH, "/usr/bin/google-chrome", "/usr/bin/google-chrome-stable", "/usr/bin/chromium", "/usr/bin/chromium-browser"];
  return candidates.find((p) => p && fs.existsSync(p));
}

async function runInChrome(chrome) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "pulse-dom-"));
  const profile = path.join(dir, "profile");
  let proc;
  try {
    const harness = fs.readFileSync(path.join(fixtures, "dom-harness.js"), "utf8");
    const built = await esbuild.build({
      stdin: { contents: harness + "\nwindow.__h = mount(document);", resolveDir: fixtures, loader: "js" } ,
      bundle: true,
      loader: { ".png": "dataurl" },
      write: false,
      format: "iife",
      platform: "browser",
      plugins: [{ name: "obsidian-stub", setup(b) { b.onResolve({ filter: /^obsidian$/ }, () => ({ path: path.join(fixtures, "obsidian-stub.js") })); } }],
    });
    fs.writeFileSync(path.join(dir, "bundle.js"), built.outputFiles[0].text);
    fs.copyFileSync(path.join(root, "styles.css"), path.join(dir, "styles.css"));
    fs.writeFileSync(
      path.join(dir, "index.html"),
      '<!doctype html><html><head><meta charset="utf-8"><link rel="stylesheet" href="styles.css"><style>body{margin:0;background:#0b121c;color:#eee;font-family:sans-serif}</style></head>' +
        '<body class="theme-dark"><script>window.__errs=[];addEventListener("error",e=>__errs.push(String(e.message)));addEventListener("unhandledrejection",e=>__errs.push(String(e.reason&&e.reason.stack||e.reason)));<\/script><script src="bundle.js"><\/script></body></html>'
    );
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
    let id = 0;
    const pending = new Map();
    ws.onmessage = (m) => { const d = JSON.parse(m.data); if (pending.has(d.id)) { pending.get(d.id)(d); pending.delete(d.id); } };
    const send = (method, params = {}) => new Promise((r) => { const i = ++id; pending.set(i, r); ws.send(JSON.stringify({ id: i, method, params })); });
    const evaluate = async (expression) => {
      const out = await send("Runtime.evaluate", { expression, awaitPromise: true, returnByValue: true });
      if (out.result.exceptionDetails) throw new Error(out.result.exceptionDetails.exception?.description || out.result.exceptionDetails.text);
      return out.result.result.value;
    };
    await send("Emulation.setDeviceMetricsOverride", { width: 1200, height: 800, deviceScaleFactor: 1, mobile: false });
    await send("Page.navigate", { url: pathToFileURL(path.join(dir, "index.html")).href });
    for (let i = 0; i < 100; i++) {
      if (await evaluate("!!window.__h").catch(() => false)) break;
      await sleep(100);
    }
    await sleep(300);
    const surface = await evaluate(`(()=>{
      const {ov,host} = window.__h, layers = [...host.querySelectorAll('canvas')];
      const own = [ov.gargantuaCanvasEl, ov.canvasEl];
      const graph = layers.find(c => !own.includes(c)), backend=ov.leaf.view.renderer;
      const original=backend.px, native=ov.nativeGraphCanvas();
      const old=graph.getContext,core=ov.gargantuaScreen,paint=ov.gargantuaCtx;
      let acquisitions=0,samples=0;
      graph.getContext=function(...args){acquisitions++;return old.apply(this,args)};
      try {
        ov.gargantuaScreen={sx:600,sy:400,horizonR:50};
        ov.gargantuaCtx={getImageData(){samples++;return {data:[5,6,7,255]}}};
        backend.px={renderer:{background:{alpha:1,color:0x050505}}};
        const opaque=ov.readGraphBackgroundLuma();
        backend.px.renderer.background={alpha:1,color:0xffffff};
        const bright=ov.readGraphBackgroundLuma();
        const reads=samples;
        ov.gargantuaScreen={sx:2,sy:2,horizonR:30};
        const corner=ov.readGraphBackgroundLuma();
        return [layers.length,layers[0]===own[0],graph===native,acquisitions,opaque<0.45,bright>0.45,reads,corner<0.45,samples];
      } finally {graph.getContext=old;backend.px=original;ov.gargantuaCtx=paint;ov.gargantuaScreen=core}
    })()`);
    assert.deepEqual(surface,[3,true,true,0,true,true,0,true,1],"R08 graph ownership and theme reads");
    const frameGate = await evaluate(`(()=>{
      const ov=window.__h.ov, pending=new Map(), render=ov.renderFrame;
      const req=window.requestAnimationFrame, cancel=window.cancelAnimationFrame;
      ov.cancelFrame();
      let id=0, draws=0, peak=0;
      try {
        window.requestAnimationFrame=cb=>{pending.set(++id,cb);peak=Math.max(peak,pending.size);return id};
        window.cancelAnimationFrame=k=>pending.delete(k);
        ov.renderFrame=()=>{draws++;ov.wakeLoop();ov.wakeLoop();return true};
        ov.wakeLoop();
        for(let i=0;i<500;i++){
          const batch=Array.from(pending.values());pending.clear();
          if(batch.length!==1)break;
          batch[0](i*16);
        }
        Object.defineProperty(document,'hidden',{value:true,configurable:true});
        document.dispatchEvent(new Event("visibilitychange"));
        ov.wakeLoop();
        const hidden=pending.size;
        delete document.hidden;
        document.dispatchEvent(new Event("visibilitychange"));
        return {draws,peak,hidden,resumed:pending.size};
      } finally {
        delete document.hidden;
        ov.cancelFrame();
        window.requestAnimationFrame=req;window.cancelAnimationFrame=cancel;
        ov.renderFrame=render;ov.wakeLoop();
      }
    })()`);
    assert.deepEqual(frameGate,{draws:500,peak:1,hidden:0,resumed:1},"R15 single frame even under reentrant wake");
    const scenario = fs.readFileSync(path.join(fixtures, "interaction-scenario.js"), "utf8");
    const result = await evaluate("(async()=>{" + scenario + "\n})()");
    const errors = await evaluate("window.__errs");
    ws.close();
    return { result:{...result,frameGate}, errors };
  } finally {
    if (proc) {
      const exited = new Promise((r) => proc.once("exit", r));
      proc.kill();
      await exited;
    }
    // Windows can release the temporary profile after the last renderer exits.
    await fs.promises.rm(dir, { recursive: true, force: true, maxRetries: 12, retryDelay: 150 });
  }
}

const chrome = findChrome();

test("50. Headless Chrome DOM interactions: rescan, health modes, language and more popovers", { skip: chrome ? false : "Chrome not installed", timeout: 60000 }, async () => {
  const { result: r, errors } = await runInChrome(chrome);
  if (process.env.PULSE_DOM_REPORT) fs.writeFileSync(process.env.PULSE_DOM_REPORT, JSON.stringify(r, null, 2));
  assert.deepEqual(errors, []);
  assert.ok(r.nativeDispatchRegression, "eye and node positions became available");
  assert.equal(r.nativeDispatchRegression.active,0);
  assert.equal(r.nativeDispatchRegression.draft,false);

  // Bug 1: rescan feedback
  assert.ok(r.repairOpen);
  assert.equal(r.rescanLabel, "🔍 复检");
  assert.equal(r.scanning.cls,true);
  assert.match(r.rescan.summary, /^巡检结果 · \d+:\d+:\d+$/);
  assert.deepEqual(r.rescan.notices, []);
  assert.ok(r.rescan.restored);
  assert.equal(r.rescanFail.notices.length, 0);
  assert.match(r.rescanFail.message,/巡检未完成/);
  assert.equal(r.rescanFail.guard, false);
  assert.equal(r.rescanFail.failErr, "");

  // Bug 2: health modes
  for (const [k, m] of [["heat", r.heat], ["missing", r.missing], ["orphan", r.orphan]]) {
    assert.ok(m.active, k);
    assert.equal(m.pressed, "true");
    assert.equal(m.activeCount, 1);
    assert.equal(m.view, k);
    assert.ok(m.pill.length > 0);
    assert.match(m.dot, /^rgb\(/, k + " dot must be solid filled");
  }
  assert.equal(new Set([r.heat.dot, r.missing.dot, r.orphan.dot]).size, 3);
  assert.equal(r.heat.banner, "热力图已开启 · 近35天活跃 12 篇");
  assert.equal(r.heat.cells, 35);
  assert.equal(new Date(r.heat.firstDay + "T00:00:00").getDay(), 1);
  assert.equal(r.missing.banner, "缺链模式 · 共 " + r.missing.count + " 项");
  assert.ok(r.missing.count > 0);
  assert.equal(r.missing.items, r.missing.count);
  assert.equal(r.missing.cells, 0);
  assert.equal(r.missingOpened, "notes/note2.md");
  assert.equal(r.orphan.banner, "孤岛模式 · 共 4 篇");
  assert.equal(r.orphan.items, 4);
  assert.match(r.orphanOpened, /^solo\//);
  assert.ok(r.orphanToggledOff);
  assert.equal(r.missingEmpty, "当前无缺链节点");
  assert.equal(r.orphanEmpty, "当前无孤岛节点");
  assert.equal(r.heatEmpty.banner, "热力图已开启 · 近35天活跃 0 篇");
  assert.ok(r.heatEmpty.hint.length > 0);

  // Bugs 3 & 4: portaled popovers
  for (const [k, p, n] of [["lang", r.lang, 8], ["more", r.more, 7]]) {
    assert.ok(p.visible, k + " visible");
    assert.ok(p.inView, k + " in viewport");
    assert.ok(p.onTop, k + " on top");
    assert.ok(p.portaled, k + " portaled");
    assert.equal(p.position, "fixed");
    assert.equal(p.items, n);
    assert.ok(p.itemsInView, k + " items in viewport");
    assert.ok(p.toolbarStable, k + " toolbar stable");
  }
  assert.ok(r.lang.toolbarOpen);
  assert.ok(r.langEscClosed && r.langOutsideClosed && r.moreEscClosed && r.moreOutsideClosed);
  assert.equal(r.langKeyboard, "en");
  assert.equal(r.langKeyboardBack, "zh");
  assert.equal(r.hoverOnGraph, true);
  assert.equal(r.hoverOverToolbar, false);

  // Secondary cleanups
  assert.ok(r.trail.empty.length > 0);
  assert.ok(r.trail.innerBar);
  assert.equal(r.trail.reused, false);
  assert.equal(r.yellowFail.length, 1);
  assert.ok(r.emptyDock);
  assert.ok(LANGS.includes(r.autoLang));
  assert.deepEqual(r.closeX, { hidden: true, audit: false });
  assert.ok(r.escLayered);
  assert.deepEqual(r.closeEsc, { hidden: true, audit: false });
  assert.deepEqual(r.inspector, {
    tabs:4, targets:6, follow:true, fits:true, meter:true, stable:true, live:true,
    diff:true, health:true, alerts:true, fold:true, esc:true, reopen:true,
  }, "R17 eye inspector updates real state in one bounded, keyboard-accessible page at a time");
  assert.deepEqual(r.legend, [1, 7, true, true, true, true, true],
    "R17 one interactive status rail keeps live status when its 7 color keys fold");
  assert.deepEqual(r.capsule, [true, true, true, true, true],
    "Dragging and mirroring the AI team leaves the native eye toolbar independent");
  for (const field of ["order","size","click","under4","boundary4","together","cancel",
    "blankDrag","snap","avoidsCards","nativeActions","dockIndependent"]) {
    assert.equal(r.toolbar[field], true, `Native graph toolbar failed ${field}`);
  }
  assert.equal(r.toolbarSaved, true, "Moving the toolbar saves its edge and offset");
  assert.equal(r.toolbarRestored, true, "Remounting restores the saved toolbar and disposes the old eye");
  assert.equal(r.buttons, 0);
  assert.deepEqual(r.reusedLeaf, [true, 0, 1, true, 1], "view replacement releases the old canvas and mounts exactly once");
  assert.equal(r.portalLeft, 0);
  assert.deepEqual(r.leftAfterUnload, [], "destroying the dock must not mount the orb and toolbar again");
});

test("51. Interaction strings have 8-language parity and graph exclusions target real chrome", async () => {
  const built = await esbuild.build({ entryPoints: [path.join(root, "src/interactionI18n.ts")], bundle: true, loader: { ".png": "dataurl" }, write: false, format: "esm", platform: "node" });
  const mod = await import("data:text/javascript;base64," + Buffer.from(built.outputFiles[0].text).toString("base64"));
  const en = mod.getInteractionDict("en");
  const keys = Object.keys(en).sort();
  const holes = (s) => (s.match(/\{\d\}/g) || []).sort().join();
  for (const lang of LANGS) {
    const d = mod.getInteractionDict(lang);
    assert.deepEqual(Object.keys(d).sort(), keys, lang);
    for (const k of keys) {
      assert.ok(d[k].length > 0, lang + "." + k);
      assert.equal(holes(d[k]), holes(en[k]), lang + "." + k);
      if (lang !== "en") assert.notEqual(d[k], en[k], lang + "." + k);
    }
  }
  assert.ok(!/[體繁點設報圖線連結監護檢掃確認]/.test(JSON.stringify(mod.getInteractionDict("zh"))));

  const ngo = fs.readFileSync(path.join(root, "src/nativeGraphOverlay.ts"), "utf8");
  assert.ok(!ngo.includes("t1p-orb-wrap"));
  assert.equal((ngo.match(/closest\([^)]*CHROME_EXCLUSION/g) || []).length, 5);
  for (const f of fs.readdirSync(path.join(root, "src"))) {
    const src = fs.readFileSync(path.join(root, "src", f), "utf8");
    assert.ok(!/create(Element|El)\(\s*["']button["']/.test(src), f + " creates a <button>");
  }
});
