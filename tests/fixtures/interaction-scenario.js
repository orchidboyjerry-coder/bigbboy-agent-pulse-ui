const q = (s) => document.querySelector(s);
const qa = (s) => [...document.querySelectorAll(s)];
const w = (ms) => new Promise((r) => setTimeout(r, ms));
const H = window.__h;
const res = {};
const vis = (e) => {
  if (!e) return { visible: false };
  const r = e.getBoundingClientRect();
  const c = getComputedStyle(e);
  const top = document.elementFromPoint(r.x + r.width / 2, r.y + r.height / 2);
  return {
    visible: e.offsetWidth > 0 && e.offsetHeight > 0 && c.display !== "none" && c.visibility !== "hidden" && Number(c.opacity) > 0,
    inView: r.left >= 0 && r.top >= 0 && r.right <= innerWidth && r.bottom <= innerHeight,
    onTop: !!top && e.contains(top),
    position: c.position,
    portaled: !!e.closest("body > .t1p-portal-root"),
    rect: [Math.round(r.x), Math.round(r.y), Math.round(r.width), Math.round(r.height)],
  };
};
const itemsInView = (sel) => qa(sel).every((e) => { const v = vis(e); return v.visible && v.inView; });
const panelRect = () => { const r = q(".t1p-orb-panel").getBoundingClientRect(); return [r.x, r.y, r.width, r.height].map(Math.round).join(","); };
const esc = () => (document.activeElement || document.body).dispatchEvent(new KeyboardEvent("keydown", { key: "Escape", bubbles: true, cancelable: true }));
const outside = () => H.host.querySelector("canvas").dispatchEvent(new PointerEvent("pointerdown", { bubbles: true, button: 0 }));

// 3. Language popover
q(".t1p-orb-core").click(); await w(350);
// Under GPU contention, wall time since click and CSS animation time can
// diverge. Assert stable geometry on consecutive rendered frames before
// measuring the popover. Keep the original wait and post-click equality.
const settledToolbar = async () => {
  const el = q(".t1p-orb-panel");
  const initial = panelRect();
  const opening = el.getAnimations().filter(a => a.transitionProperty && a.playState !== "finished");
  const observed = { initial, running:opening.map(a=>[a.transitionProperty,a.currentTime]) };
  if (opening.length) {
    let timer;
    try {
      await Promise.race([
        Promise.all(opening.map(a=>a.finished)),
        new Promise((_,reject)=>{timer=setTimeout(()=>reject(Error("toolbar transition did not settle")),2000)})
      ]);
    } finally { clearTimeout(timer) }
  }
  const stable = panelRect();
  await new Promise(requestAnimationFrame);
  if (panelRect() !== stable || !el.classList.contains("is-open")) throw Error("toolbar moved before opening a popover");
  (res.toolbarStarts ||= []).push({...observed,stable});
  return stable;
};
const before = await settledToolbar();
q(".t1p-orb-lang").click(); await w(300);
const lang = q(".ap-lang-popover");
res.lang = { ...vis(lang), items: qa(".ap-lang-popover div[role=button][tabindex='0']").length, itemsInView: itemsInView(".ap-lang-opt"), toolbarStable: panelRect() === before, toolbarOpen: q(".t1p-orb-panel").classList.contains("is-open") };
esc(); await w(50);
res.langEscClosed = !q(".ap-lang-popover");
q(".t1p-orb-lang").click(); await w(100);
outside(); await w(50);
res.langOutsideClosed = !q(".ap-lang-popover");
q(".t1p-orb-lang").click(); await w(100);
const en = q(".ap-lang-opt[data-lang=en]");
en.focus();
en.dispatchEvent(new KeyboardEvent("keydown", { key: "Enter", bubbles: true, cancelable: true }));
await w(100);
res.langKeyboard = H.settings.language;
q(".t1p-orb-lang").click(); await w(100);
const zh = q(".ap-lang-opt[data-lang=zh]");
zh.focus();
zh.dispatchEvent(new KeyboardEvent("keydown", { key: " ", bubbles: true, cancelable: true }));
await w(100);
res.langKeyboardBack = H.settings.language;

// 4. More popover
await w(300);
const before2 = await settledToolbar();
q(".t1p-orb-more").click(); await w(300);
const more = q(".t1p-more-popover");
res.more = { ...vis(more), items: qa(".t1p-more-popover .t1p-more-item[role=button]").length, itemsInView: itemsInView(".t1p-more-item"), toolbarStable: panelRect() === before2 };
esc(); await w(50);
res.moreEscClosed = more.classList.contains("is-hidden");
q(".t1p-orb-more").click(); await w(100);
outside(); await w(50);
res.moreOutsideClosed = more.classList.contains("is-hidden");

// Empty trail drawer
const origTrail = H.manager.getActivityTrail.bind(H.manager);
H.manager.getActivityTrail = () => [];
q(".t1p-orb-more").click(); await w(100);
q(".t1p-more-item").click(); await w(100);
res.trail = { empty: q(".t1p-trail-empty")?.textContent || "", innerBar: !!q(".t1p-trail .t1p-trail-replay-bar"), reused: !!q(".t1p-trail .t1p-replay-bar") };
esc(); await w(50);
H.manager.getActivityTrail = origTrail;

// Hover exclusion over toolbar
const nodePt = [...H.ov.lastCoords.values()][0];
const hr = H.host.getBoundingClientRect();
const move = (el) => el.dispatchEvent(new MouseEvent("mousemove", { bubbles: true, clientX: hr.x + nodePt.x, clientY: hr.y + nodePt.y }));
move(H.host.querySelector("canvas"));
await w(900);
res.hoverOnGraph = q(".t1p-hover-card").classList.contains("is-visible");
move(q(".t1p-orb-panel"));
await w(300);
res.hoverOverToolbar = q(".t1p-hover-card").classList.contains("is-visible");

// 1. Rescan
q(".t1p-orb-healthCenter").click(); await w(700);
res.repairOpen = vis(q(".t1p-repair-panel")).visible;
const n0 = globalThis.__notices.length;
const btn = q(".t1p-rp-rescan");
res.rescanLabel = btn.textContent;
btn.click();
const sb = q(".t1p-rp-rescan");
res.scanning = { cls: H.ov.isRepairScanning, text: sb?.textContent || "" };
sb?.click();
for(let n=0;n<80&&H.ov.isRepairScanning;n++)await w(45);
const summary = q(".t1p-rp-summary")?.textContent || "";
res.rescan = { summary, notices: globalThis.__notices.slice(n0), restored: !q(".t1p-rp-rescan").classList.contains("is-scanning") };

// 2. Health modes
const mode = async (v) => {
  q('.t1p-health-radio[data-view="' + v + '"]').click(); await w(120);
  const r = q('.t1p-health-radio[data-view="' + v + '"]');
  const dot = getComputedStyle(r.querySelector(".t1p-health-radio-dot")).backgroundColor;
  const b = q(".t1p-health-banner");
  return {
    active: r.classList.contains("is-active"),
    pressed: r.getAttribute("aria-pressed"),
    activeCount: qa(".t1p-health-radio.is-active").length,
    dot,
    view: q(".t1p-health-view").dataset.view,
    banner: b?.textContent || "",
    count: Number(b?.dataset.count ?? -1),
    cells: qa(".t1p-health-cell").length,
    items: qa(".t1p-health-item").length,
    pill: q(".t1p-health-mode-pill")?.textContent || "",
    firstDay: q(".t1p-health-cell")?.dataset.day || "",
  };
};
res.heat = await mode("heat");
res.missing = await mode("missing");
q(".t1p-health-item-open").click(); await w(50);
res.missingOpened = H.opened.slice(-1)[0] || "";
res.orphan = await mode("orphan");
q(".t1p-health-item-txt").click(); await w(50);
q(".t1p-health-item-open").click(); await w(50);
res.orphanOpened = H.opened.slice(-1)[0] || "";
res.orphanToggledOff = (await mode("orphan")).active === false;

// Empty states
const saved = H.ov.repairReport;
H.ov.repairReport = { ...saved, issues: [] };
H.ov.ambientHealth = H.ov.repairReport;
res.missingEmpty = (await mode("missing")).banner;
const origOrphans = H.manager.getOrphanNodeIds.bind(H.manager);
H.manager.getOrphanNodeIds = () => new Set();
res.orphanEmpty = (await mode("orphan")).banner;
H.manager.getOrphanNodeIds = origOrphans;
for (const f of H.files) f.stat.mtime = Date.now() - 90 * 86400000;
const he = await mode("heat");
res.heatEmpty = { banner: he.banner, hint: q(".t1p-health-empty")?.textContent || "" };
H.ov.repairReport = saved;
H.ov.ambientHealth = saved;

// Rescan failure
const origMd = H.app.vault.getMarkdownFiles, origHealth=H.manager.observeHealth;
H.app.vault.getMarkdownFiles = () => { if (new Error().stack.includes("scanVaultForRepair")) throw new Error("boom"); return origMd(); };
const n1 = globalThis.__notices.length;
let failErr = "";
try { H.manager.observeHealth=async()=>{throw Error("boom")};await H.ov.runRepairScan(false, true); } catch (e) { failErr = String(e); }
H.app.vault.getMarkdownFiles = origMd;H.manager.observeHealth=origHealth;
res.rescanFail = {message:H.ov.repairLastSummary, notices: globalThis.__notices.slice(n1), failErr, guard: H.ov.isRepairScanning };
H.ov.renderRepairPanel();

// Yellow candidate failure
const n2 = globalThis.__notices.length;
await H.ov.handleApplyYellowCandidate({ id: "x", path: "missing/none.md", title: "x", code: "x", tier: "confirm" }, { label: "x", kind: "x" });
res.yellowFail = globalThis.__notices.slice(n2);

res.emptyDock=!q(".t1p-dock")&&!q(".t1p-card");
// getLang auto
H.settings.language = "auto";
res.autoLang = H.ov.getLang();
H.settings.language = "zh";

// Close repair
q(".t1p-repair-panel .t1p-ip-close").click(); await w(50);
res.closeX = { hidden: q(".t1p-repair-panel").classList.contains("is-hidden"), audit: H.settings.showHealthAudit };
q(".t1p-orb-healthCenter").click(); await w(600);
q(".t1p-orb-lang").click(); await w(100);
esc(); await w(50);
res.escLayered = !q(".ap-lang-popover") && !q(".t1p-repair-panel").classList.contains("is-hidden");
esc(); await w(50);
res.closeEsc = { hidden: q(".t1p-repair-panel").classList.contains("is-hidden"), audit: H.settings.showHealthAudit };

// Only one eye page should be mounted. Simulated host snapshots never contact a model.
{
  const {ov, host, files} = H;
  const jelly = ov.codexJellyfish, original = jelly.getInspectSnapshot;
  const available=H.manager.isCodexAvailable;
  H.state.hosts=[{id:"codex",name:"Codex",role:"hand",enabled:true,detected:true,status:"connected",icon:"",evidence:["session"]}];
  H.manager.handleEvent({bot_id:"review",state:"reading",phase:"start",task_id:"test-visible",target_path:files[0].path});
  H.manager.isCodexAvailable=()=>true;
  jelly.ingestSignal({state:"reading",observerName:"Codex · JSONL",targets:[],taskId:"sample"});
  const snap = { ...original.call(jelly), isTest:false, stateLabel:"demo", contextLoadPct:42,
    targets:files.slice(0,6).map((f,i)=>({label:f.name,nodeId:f.path,mode:i?"read":"write"})) };
  const p = ov.jellyPopEl;
  const page = id=>p.querySelector("[data-eye-tab="+id+"]").click();
  try {
    jelly.getInspectSnapshot=()=>snap;
    ov.showJellyfishInspectPopover(host.clientWidth - 10,host.clientHeight - 10);
    const pane = p.querySelector(".t1p-eye-pane");
    const box = p.getBoundingClientRect(), bounds = host.getBoundingClientRect();
    res.inspector = {
      tabs:p.querySelectorAll("[data-eye-tab][aria-label]").length,
      targets:pane.querySelectorAll(".t1p-ip-row").length,
      follow:!!p.querySelector("[data-v25=follow][aria-pressed]"),
      fits:box.right<=bounds.right && box.bottom<=bounds.bottom &&
        pane.getBoundingClientRect().bottom<=p.querySelector(".t1p-ip-actions").getBoundingClientRect().top,
      meter:!!pane.querySelector(".t1p-eye-meter [role=img]"),
    };
    ov.refreshEyePanel();
    res.inspector.stable = p.contains(pane);
    snap.contextLoadPct=-1;
    snap.targets=snap.targets.slice(0,2);
    ov.refreshEyePanel();
    res.inspector.live = p.querySelectorAll(".t1p-ip-row").length===2 && !p.querySelector(".t1p-eye-meter");
    page("reconcile");
    res.inspector.diff = !!p.querySelector(".t1p-eye-diff") && !p.querySelector(".t1p-p4-center");
    res.inspector.health = !p.querySelector("[data-eye-tab=health]") && qa(".t1p-health-panel").length===1;
    page("alerts");
    res.inspector.alerts = !!p.querySelector(".t1p-p4-center") && !p.querySelector(".t1p-p1-section");
    page("insights");
    res.inspector.fold = !!p.querySelector("details.t1p-eye-group") && !p.querySelector(".t1p-p4-center");
    esc();
    res.inspector.esc = p.classList.contains("is-hidden");
    ov.showJellyfishInspectPopover(10,10);
    res.inspector.reopen = p.dataset.page==="live";
  } finally {
    jelly.getInspectSnapshot=original;
    jelly.clearAll();H.state.hosts=[];H.manager.isCodexAvailable=available;
    H.manager.handleEvent({bot_id:"review",state:"idle",phase:"done",task_id:"test-visible"});
    p.classList.add("is-hidden");
  }
}

// Renderer regression only. No model calls, no production claims from this fixture.
const graphRect = H.host.getBoundingClientRect();
for(let n=0;n<25&&!H.ov.codexJellyfish.getBrainScreenPoint();n++)await w(90);
const firstPoint = [...H.ov.lastCoords].find(([,pt])=>pt.x>60 && pt.x<860 && pt.y>80 && pt.y<700);
const eye = H.ov.codexJellyfish.getBrainScreenPoint();
if (firstPoint && eye) {
  const [name, point] = firstPoint;
  const pointer = (type, pt, shiftKey, buttons) => {
    H.host.querySelector("canvas").dispatchEvent(new PointerEvent(type, {
      pointerId:23, button:0, buttons, shiftKey, bubbles:true,cancelable:true,
      clientX:graphRect.left+pt.x, clientY:graphRect.top+pt.y,
    }));
  };
  pointer("pointerdown",point,true,1);
  pointer("pointermove",eye,true,1);
  pointer("pointerup",eye,true,0);
  pointer("pointerup",eye,true,0);
  pointer("pointerdown",point,true,1);
  pointer("pointermove",eye,true,1);
  pointer("pointercancel",eye,true,0);
  pointer("pointerup",eye,true,0);
  res.nativeDispatchRegression={name,active:H.manager.getActiveAgents().length,draft:!!q(".t1p-cx")};
}
// Drag the actual card, not the native graph controls. Verify both dock sides.
{
  const legend = q(".t1p-v24-legend");
  const keys = q(".t1p-v24-keys");
  const status = q(".t1p-v24-status");
  const key = (k) => legend.dispatchEvent(new KeyboardEvent("keydown", { key:k, bubbles:true, cancelable:true }));
  legend.click();
  H.manager.broadcastDomSync();
  const compact = H.settings.hideColorLegend && legend.getAttribute("aria-expanded")==="false"
    && !vis(keys).visible && vis(status).visible;
  key("Enter");
  const opened = !H.settings.hideColorLegend && vis(keys).visible && vis(status).visible;
  key(" ");
  const closed = !vis(keys).visible;
  legend.click();
  res.legend = [qa(".t1p-v24-legend").length, qa(".t1p-v24-legend-item").length,
    compact, opened, closed, legend.contains(status), vis(keys).visible];
  H.ov.dock.setDockMode("full",false);
  H.state.hosts=[{id:"claude",name:"Claude",role:"brain",enabled:true,detected:true,status:"connected",icon:"",evidence:["process"]}];
  H.settings.dockSide="right";
  H.manager.handleEvent({bot_id:"A01",bot_name:"Claude",state:"reading",ttl_ms:30000});
  H.manager.broadcastDomSync();
  const card=q('.t1p-card[data-bot-id="A01"]');
  const toolbar=q(".graph-controls.t1p-native-toolbar");
  const dock=q(".t1p-dock");
  const box=(el)=>el.getBoundingClientRect();
  const pointer=(kind,x)=> (kind==="pointerdown"?card:window).dispatchEvent(new PointerEvent(kind,{
    pointerId:49, button:0, buttons:kind==="pointerup"?0:1, bubbles:true, cancelable:true, clientX:x,clientY:200
  }));
  const matchesSide = (left) => {
    const c=box(card), b=box(H.host), f=box(card.querySelector(".t1p-follow"));
    const middle=b.left+b.width/2;
    const anchor=box(card.querySelector(".t1p-anchor")), dot=box(card.querySelector(".t1p-anchor-right"));
    return dock.classList.contains(left?"is-left":"is-right") && !dock.contains(toolbar) &&
      (left ? c.right<middle && f.left>c.right && dot.right<c.left : c.left>middle && f.right<c.left && dot.left>c.right) &&
      f.width>=24 && Math.abs(f.left+f.width/2-anchor.left-anchor.width/2)<1 &&
      parseFloat(getComputedStyle(card).borderTopLeftRadius)>=c.height/2;
  };
  const original=box(dock).left, fixed=box(toolbar);
  const stationary=()=>box(toolbar).left===fixed.left && box(toolbar).top===fixed.top;
  pointer("pointerdown",1000); pointer("pointermove",920);
  const independent=box(dock).left===original-80 && stationary();
  pointer("pointercancel",100);
  const cancelled=box(dock).left===original && stationary();
  pointer("pointerdown",1000); pointer("pointermove",100); pointer("pointerup",100);
  const left=matchesSide(true);
  pointer("pointerdown",100); pointer("pointermove",1000); pointer("pointerup",1000);
  res.capsule=[independent,cancelled,left,matchesSide(false),q(".t1p-orb-core").parentElement===toolbar];
  res.toolbar=await H.checkNativeToolbar(H.host);
  res.toolbarSaved=H.state.savedToolbar?.edge==="left" && Number.isFinite(H.state.savedToolbar.offset);
}
res.buttons = qa("button").length;
// A direct switch can reuse the same WorkspaceLeaf with a new view.
{
  const leaf = H.ov.leaf, old = leaf.view.containerEl;
  const fresh = document.createElement("div");
  fresh.className = "workspace-leaf-content";
  fresh.dataset.type = "localgraph";
  const host = fresh.createDiv({cls:"view-content"});
  host.style.cssText = "width:1200px;height:800px";
  const cv = host.createEl("canvas"); cv.width = 1200; cv.height = 800;
  const controls = H.makeNativeGraphControls(host);
  H.settings.toolbarPosition = H.state.savedToolbar && JSON.parse(JSON.stringify(H.state.savedToolbar));
  old.replaceWith(fresh);
  leaf.view = {containerEl:fresh,renderer:{nodes:[],links:[],changed(){}}};
  H.app.workspace.getLeavesOfType = t => t === "localgraph" ? [leaf] : [];
  H.manager.syncLeaves();
  const replacement = H.manager.overlays.get(leaf);
  H.manager.syncLeaves();
  await w(50);
  const b = controls.getBoundingClientRect(), area = host.getBoundingClientRect();
  res.toolbarRestored = old.querySelectorAll(".t1p-orb-core").length===0 &&
    controls.querySelectorAll(":scope > .t1p-orb-core").length===1 &&
    [b.left-area.left,b.top-area.top,b.width,b.height].every((v,i)=>Math.abs(v-res.toolbar.rect[i])<1);
  res.reusedLeaf = [!!H.ov.destroyed, old.querySelectorAll(".t1p-overlay-canvas").length,
    fresh.querySelectorAll(".t1p-overlay-canvas").length,
    replacement === H.manager.overlays.get(leaf), H.manager.overlays.size];
}
H.manager.destroy();
res.portalLeft = qa(".t1p-portal-root").length;
res.leftAfterUnload = qa(".t1p-orb-stage, .t1p-orb-core, .t1p-native-toolbar, .t1p-orb-panel-portal, .t1p-overlay-canvas, .t1p-select-bar").map(e=>e.className);
return res;
