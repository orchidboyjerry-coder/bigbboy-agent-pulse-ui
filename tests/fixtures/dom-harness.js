import palette from "./obsidian-palette.json";
import { NativeGraphOverlayManager } from "../../src/nativeGraphOverlay";
import { DEFAULT_SETTINGS } from "../../src/types";
import { TFile } from "obsidian";

export function installDom(win) {
  const P = win.HTMLElement.prototype;
  P.createEl = function(tag, o = {}) { const e = this.ownerDocument.createElement(tag); if (o.cls) e.className = Array.isArray(o.cls)?o.cls.join(" "):o.cls; if (o.text != null) e.textContent = o.text; if (o.attr) for (const [k,v] of Object.entries(o.attr)) e.setAttribute(k, String(v)); this.appendChild(e); return e; };
  P.createDiv = function(o){ return this.createEl("div", o); };
  P.createSpan = function(o){ return this.createEl("span", o); };
  P.addClass = function(...c){ this.classList.add(...c); };
  P.removeClass = function(...c){ this.classList.remove(...c); };
  P.toggleClass = function(c, v){ this.classList.toggle(c, v); };
  P.hasClass = function(c){ return this.classList.contains(c); };
  P.setText = function(t){ this.textContent = t; };
  P.empty = function(){ this.replaceChildren(); };
}

export function makeNativeGraphControls(host) {
  const controls = host.createDiv({ cls: "graph-controls is-close" });
  controls.style.position = "absolute";
  for (const [action, icon] of [["open","settings"], ["animate","wand-2"]]) {
    const button = controls.createDiv({ cls: "clickable-icon graph-controls-button mod-" + action });
    const svg = host.ownerDocument.createElementNS("http://www.w3.org/2000/svg", "svg");
    svg.setAttribute("class", "svg-icon lucide-" + icon);
    button.append(svg);
    button.addEventListener("click", () => {
      button.dataset.activations = String(Number(button.dataset.activations || 0) + 1);
    });
  }
  return controls;
}

export async function checkNativeToolbar(host) {
  const win = host.ownerDocument.defaultView;
  const wait = () => new Promise(resolve => win.setTimeout(resolve, 40));
  const frame = host.querySelector(".graph-controls.is-close.t1p-native-toolbar");
  if (!frame) throw Error("Missing native graph toolbar");
  const eye = frame.querySelector(":scope > .clickable-icon.t1p-orb-core");
  const settings = frame.querySelector(":scope > .clickable-icon.graph-controls-button.mod-open");
  const wand = frame.querySelector(":scope > .clickable-icon.graph-controls-button.mod-animate");
  const buttons = [eye, settings, wand];
  if (buttons.some(el => !el)) throw Error("Missing eye, graph settings or animation");
  const box = el => el.getBoundingClientRect();
  const near = (a, b) => Math.abs(a - b) < 1;
  const open = () => eye.getAttribute("aria-expanded") === "true" &&
    !!host.querySelector(".t1p-orb-panel.is-open");
  const point = el => {
    const b = box(el);
    return { x:b.left + b.width/2, y:b.top + b.height/2 };
  };
  const trace = (el, dx, dy, cancel = false) => {
    const start = el === frame ? {x:box(frame).left+2, y:box(frame).top+2} : point(el);
    const fire = (type, x, y) => el.dispatchEvent(new win.PointerEvent(type, {
      bubbles:true, cancelable:true, pointerId:77, pointerType:"mouse", isPrimary:true,
      clientX:x, clientY:y, button:0, buttons:type==="pointerdown"||type==="pointermove" ? 1 : 0,
      detail:type==="click" ? 1 : 0
    }));
    const endX = start.x + dx, endY = start.y + dy;
    const before = buttons.map(el=>box(el));
    fire("pointerdown",start.x,start.y);
    if (dx || dy) fire("pointermove",endX,endY);
    const shift = buttons.map((el,i)=>[box(el).left - before[i].left,box(el).top - before[i].top]);
    fire(cancel ? "pointercancel" : "pointerup",endX,endY);
    // DOM dispatchEvent does not synthesize Chromium's trailing click.
    if (!cancel) fire("click",endX,endY);
    return shift;
  };
  await wait();
  const area = box(host), original = box(frame), cards = host.querySelector(".t1p-cards");
  const dock = box(cards);
  const order = buttons.every((el,i) => !i || (el.previousElementSibling===buttons[i-1] &&
    box(el).top >= box(buttons[i-1]).bottom && near(box(el).left,box(eye).left)));
  const size = buttons.every(el => box(el).width===32 && box(el).height===32);
  if (open()) eye.click();
  trace(eye,0,0);
  const click = open();
  if (open()) eye.click();
  const under4 = [eye,frame].every(handle => {
    const small = trace(handle,0,3);
    const opened = open();
    if (opened) eye.click();
    return opened && small.every(([x,y]) => x===0 && y===0) &&
      near(box(frame).left,original.left) && near(box(frame).top,original.top);
  });
  const direction = point(frame).y < point(host).y ? 1 : -1;
  const threshold = trace(eye,0,4*direction);
  const boundary4 = !open() && threshold.every(([x,y]) => near(x,0) && near(y,4*direction));
  const prior = box(frame);
  const dx = point(host).x - point(frame).x, dy = point(host).y - point(frame).y;
  const moved = trace(eye,dx,dy,true);
  const together = moved.every(([x,y]) => near(x,dx) && near(y,dy)) && Math.hypot(dx,dy)>4;
  const cancel = near(box(frame).left,prior.left) && near(box(frame).top,prior.top) && !open();
  trace(eye,point(cards).x-point(frame).x,point(cards).y-point(frame).y);
  const dropped = box(frame);
  const atDrop = box(cards);
  const avoidsCards = atDrop.width>0 && atDrop.height>0 && (dropped.right<=atDrop.left ||
    dropped.left>=atDrop.right || dropped.bottom<=atDrop.top || dropped.top>=atDrop.bottom);
  const shift = trace(frame, area.left-box(frame).left+12, point(host).y-point(frame).y);
  await wait();
  const last = box(frame);
  const blankDrag = !open() && shift.every(([x,y]) => near(x,shift[0][0]) && near(y,shift[0][1])) &&
    Math.hypot(...shift[0])>4;
  const snap = near(last.left-area.left,8) && last.top>=area.top && last.bottom<=area.bottom;
  const after = box(cards);
  const dockIndependent = near(dock.left,after.left) &&
    near(after.top, cards.parentElement.classList.contains("is-right") ? last.bottom+12 : area.top+80);
  const before=Number(settings.dataset.activations || 0);
  settings.click();
  wand.click();
  const nativeActions=Number(settings.dataset.activations)===before+1 && !open() &&
    wand.classList.contains("t1p-scan") && wand.getAttribute("aria-pressed")==="true";
  return { order,size,click,under4,boundary4,together,cancel,blankDrag,snap,avoidsCards,
    nativeActions,dockIndependent,rect:[last.left-area.left,last.top-area.top,last.width,last.height] };
}

export function mount(doc) {
  installDom(doc.defaultView);
  for (const [k,v] of Object.entries(palette.values[doc.body.classList.contains("theme-dark")?"dark":"light"])) doc.body.style.setProperty(k,v);
  const container = doc.createElement("div"); container.className="workspace-leaf-content"; container.setAttribute("data-type","graph");
  doc.body.appendChild(container);
  const host = container.createDiv({cls:"view-content"});
  host.style.width="1200px"; host.style.height="800px";
  const cv = host.createEl("canvas"); cv.width=1200; cv.height=800; cv.style.width="1200px"; cv.style.height="800px";
  makeNativeGraphControls(host);
  const now = Date.now();
  const contents = new Map();
  const files = [];
  const resolved = {}; const unresolved = {};
  for (let i=0;i<12;i++){
    const p = (i<8?"notes/":"solo/")+"note"+i+".md";
    const f = new TFile(p); f.stat.mtime = now - i*3600_000; f.stat.ctime = f.stat.mtime;
    files.push(f);
    contents.set(p, "# note"+i+"\n\nSome meaningful body text for this note number "+i+" with enough words to count as a real note.\n");
    resolved[p] = i<8 ? { ["notes/note"+((i+1)%8)+".md"]: 1 } : {};
    unresolved[p] = i===2 ? { "ghost-target": 1 } : {};
  }
  contents.set("notes/note2.md", contents.get("notes/note2.md")+"\n[[ghost-target]]\n");
  const store = new Map();
  const nodes = files.map((f,i)=>({ id:f.path, x: 200+(i%4)*180, y: 150+Math.floor(i/4)*200 }));
  const renderer = { nodes, links: [], panX:0, panY:0, scale:1, changed(){} };
  const leaf = { view: { containerEl: container, renderer } };
  const opened = [];
  const app = {
    vault: {
      configDir: ".obsidian",
      getMarkdownFiles: ()=>files, getFiles: ()=>files,
      getAbstractFileByPath: (p)=>files.find(f=>f.path===p)||null,
      cachedRead: async (f)=>contents.get(f.path)||"",
      read: async (f)=>contents.get(f.path)||"",
      modify: async (f,c)=>{ contents.set(f.path,c); f.stat.mtime=Date.now(); },
      process: async (f,fn)=>{ const c=fn(contents.get(f.path)||""); contents.set(f.path,c); return c; },
      create: async (p,c)=>{ const f=new TFile(p); files.push(f); contents.set(p,c); return f; },
      createFolder: async (p)=>{ store.set(p,""); },
      on: ()=>({}), offref(){},
      adapter: { exists: async p=>store.has(p), read: async p=>store.get(p)||"", write: async (p,c)=>{store.set(p,c);}, remove: async p=>{store.delete(p);} },
    },
    metadataCache: { resolvedLinks: resolved, unresolvedLinks: unresolved, getFileCache: ()=>({ tags: [], links: [] }), on:()=>({}), offref(){}, getFirstLinkpathDest:()=>null },
    workspace: { getLeavesOfType: (t)=>t==="graph"?[leaf]:[], getActiveFile:()=>null, getLeaf:()=>({openFile: async f=>{opened.push(f.path);}}), on:()=>({}), offref(){} },
  };
  const settings = JSON.parse(JSON.stringify(DEFAULT_SETTINGS));
  settings.autoFitGraphViewport=false; settings.language="zh"; settings.exemptFolders=[];
  const state={test:false,events:0,hosts:[]};
  globalThis.__notices=[];
  const manager = new NativeGraphOverlayManager(app, {
    getHosts:()=>state.hosts, getVersion:()=>"0.18.0", getSettings:()=>settings, saveSettings: async()=>{
      if (settings.toolbarPosition) state.savedToolbar = {...settings.toolbarPosition};
    },
    getServerStatus:()=>({listening:false,port:0,error:"",lastPacketAt:0}),
    onActivityChange(){}, onStopDemo(){ state.test=false; manager.clearTestBucketAndVisuals(); },
    isTestLoopRunning:()=>state.test, onApplyPreset(){},
  });
  manager.syncLeaves();
  const ov = [...manager.overlays.values()][0];
  return { manager, ov, host, settings, state, opened, files, contents, app, checkNativeToolbar, makeNativeGraphControls };
}
